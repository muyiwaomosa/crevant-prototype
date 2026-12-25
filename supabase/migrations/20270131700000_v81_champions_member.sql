-- Splitpost v8.1: Community Champions for member Production, PREPARED, NOT ACTIVATED (founder: "Prepare Champions",
-- Dec 25, 2026). The smallest forward migration that gives member Production the Champions board the v8 app reads while
-- champions_periods and split_journey stay off (src/app/champions.tsx ChampionsView: app_champions, app_champions_opt_in,
-- app_champions_set_show), under every Champions decision the founder has made, without any economic migration.
--
-- Why a forward migration, and not the Staging chain. Read from the SQL:
--   * 20270126500000 (the Champions base) is older than migrations member Production already has, so it could only go
--     out of order (supabase db push --include-all), which release-db-members-production.yml does not do (only the
--     reviewed out-of-order release of 20261225000000 ever did).
--   * 20270129400000 (split journey and periods) creates sim.split_journey_entries and sim.split_journey_achievements,
--     SQL functions that read sim.loyalty_live_settings and sim.loyalty_live_shares, which only the held, ECONOMIC
--     20270129300000 (live Connection Points engine) creates: it cannot be applied without that migration, and the
--     founder has not released it. 20270129400000 also replaces public.app_activity_summary (a member-visible change).
--   * 20270129550000 (the approved privacy notice gate and rounding) drops two functions only 20270129400000 creates and
--     comments on public.app_champions_period, so it cannot be applied without 20270129400000.
--   * 20270130100000 (categories; referral points on no board) and 20270131400000 (photos, interests, wording) build on
--     both (period and category boards, previous totals).
-- This migration therefore carries, copied exactly, 20270126500000 and the parts of 20270129550000, 20270130100000 and
-- 20270131400000 that the Weekly, Monthly and All-time board (app_champions) uses. Nothing of the period, category, My
-- Clique, movement or rising boards; nothing of the split journey; nothing of 20270129300000 or 20270130000000. Those
-- held migrations stay held; on member Production this migration supersedes them for these objects
-- (scripts/db/members-held-guard.mjs, REVIEWED_SUPERSEDING_MIGRATIONS: the guard refuses to release them after it).
--
-- Founder decisions it applies (each already implemented on Staging, now on member Production too):
--   * Dec 9 (SP-UX-002 v1.3 §3, with P1): opt-in only; founder, tester, team, sample, official, synthetic, managed,
--     restricted and held accounts never shown (ops.champions_excluded, 20270126500000); leaving, blocks and account
--     deletion apply on the next read; no prizes; never cached.
--   * Dec 18 Q3 and Q5 (20270129550000): one leaderboard behind one approved privacy notice: the caller and every listed
--     member must have accepted EXACTLY a Member Privacy Notice version the founder approved for the leaderboard
--     (ops.champions_privacy_versions, EMPTY: the board answers empty until the founder records a version with
--     ops.set_champions_privacy_versions in the SQL Editor and members accept it).
--   * Dec 18 Q4 (20270129550000): other members' points rounded to the nearest 10 on the server; the caller's own exact;
--     positions from the exact points.
--   * Dec 18 (20270130100000): referral points count on no board, including the Weekly, Monthly and All-time board.
--   * Dec 25 (20270131400000): rows carry member_id (for the public profile photo) and interest only for members who
--     opted in under the 2026-12-25 wording; the opt-in records the wording accepted.
--   * Dec 25 (new here, founder decisions on this release): the Weekly, Monthly and All-time board checks that the
--     caller and every listed member confirmed they are 18 or older (ops.adult_attested), as the period board does; and
--     the refresh is scheduled daily at 05:53 UTC with pg_cron, as on Staging (section 7).
--
-- On Staging, and on any database where the full chain ran, every object here already exists with exactly this
-- definition: the tables, the history and the recorded approvals are created only where absent, the counted entries
-- and the refresh only where they never existed, the referral filter only where sim.champions_counted_entries_all is
-- absent, the schedule only where no job of that name exists, and every other function is replaced by its identical
-- text. So applying it there changes exactly one thing: sim.champions_board gains the two adult checks
-- (scripts/members-workflows.test.mjs proves each function text is the held one, that one with exactly those checks).
--
-- Not economic. Nothing here writes, reads for writing, or changes a point rule, ledger, award, balance, loyalty
-- setting, earning rule, reward rule, fan pool, settlement or Connection Points value. The board reads confirmed points
-- (sim.champions_counted_entries, read only) into its own totals (sim.champions_totals) through sim.champions_refresh,
-- which does nothing while community_champions is off (section 7 schedules it daily; while the switch is off each run
-- returns at once and writes nothing).
-- No trigger on any point table. No switch is created, turned on or off: community_champions stays off (created off by
-- 20270126000000), champions_periods and split_journey stay off. No policy text, no policy requirement.
--
-- With community_champions off (as on member Production): app_champions, app_champions_opt_in and the two
-- app_champions_set_show refuse with not_available, so members see no Champions anywhere (as today).
--
-- Rollback: on member Production, the switch (community_champions stays off, or is turned off again: every member
-- function refuses and the refresh does nothing; the job can also be removed: select cron.unschedule('ux13-champions-refresh')). Database: forward only there. scripts/db/rollback-v81-champions-member.sql
-- removes exactly what this migration created on a database that had none of the Champions objects before it (a
-- throwaway copy of member Production; refused where any held Champions migration ran, so never on Staging); running
-- it on member Production would need the founder's separate approval, and deletes every member's Champions choice.

-- ---------------------------------------------------------------------------
-- 0. The Champions base of 20270126500000 (SP-UX-002 v1.3 S7): the opt-in, settings, totals and held weeks, the
--    Toronto periods, the exclusion, the counted entries, the refresh, the founder's review and settings. Tables, and
--    the functions a later held migration replaces (the counted entries and the refresh), are created only where
--    absent, so on Staging nothing here changes; the functions no migration replaces are written in their identical
--    text.

do $do$
begin
  if to_regclass('social.champion_preferences') is null then
    create table social.champion_preferences (
      member_id          uuid primary key references auth.users (id) on delete cascade,
      show_in_champions  boolean not null default false,
      updated_at         timestamptz not null default pg_catalog.now()
    );
    comment on table social.champion_preferences is 'Community Champions opt-in (SP-UX-002 v1.3 S7, 20270126500000). Default not shown: no row, or false. Written only by public.app_champions_set_show; read live by public.app_champions on every call. Removed with the account (on delete cascade).';
    alter table social.champion_preferences enable row level security;
    revoke all on table social.champion_preferences from public, anon, authenticated, service_role;
  end if;
  if to_regclass('sim.champions_settings') is null then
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
  end if;
  if to_regclass('sim.champions_totals') is null then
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
  end if;
  if to_regclass('sim.champions_week_holds') is null then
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
  end if;
end $do$;

-- Toronto periods: Monday to Sunday, calendar month.
create or replace function sim.champions_week_of(p_at timestamptz)
returns date
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.date_trunc('week', p_at at time zone 'America/Toronto')::date;
$$;
revoke all on function sim.champions_week_of(timestamptz) from public, anon, authenticated, service_role;

create or replace function sim.champions_month_of(p_at timestamptz)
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
create or replace function ops.champions_excluded(p_member uuid)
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

-- The counted entries (pack §3) and the refresh, as 20270126500000 wrote them, only where they have never existed:
-- where a later migration replaced or renamed them (Staging), they are left exactly as they are.
do $do$
begin
  if to_regprocedure('sim.champions_counted_entries(timestamptz)') is null
     and to_regprocedure('sim.champions_counted_entries_all(timestamptz)') is null then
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
  end if;
  if to_regprocedure('sim.champions_refresh()') is null then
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
  end if;
end $do$;

create or replace function sim.champions_review_week(p_member uuid, p_week date, p_release boolean, p_actor text, p_reason text)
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

create or replace function sim.champions_configure(p_multiple numeric, p_min_weeks integer, p_actor text)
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
-- 1. The approved privacy notice versions and their history (as 20270129550000 §1 and §2 wrote them). Created only
--    where absent: on Staging, and anywhere the full chain ran, they exist and are left exactly as they are.

do $do$
begin
  if to_regclass('ops.champions_privacy_versions') is null then
    create table ops.champions_privacy_versions (
      version      text primary key check (version ~ '^[1-9][0-9]{0,3}\.[0-9]{1,4}(-[a-z0-9]{1,16})?$'),
      approved_at  timestamptz not null default pg_catalog.now(),
      approved_by  text not null check (char_length(approved_by) between 1 and 100 and strpos(approved_by, '@') = 0),
      reason       text not null check (char_length(reason) between 1 and 500)
    );
    comment on table ops.champions_privacy_versions is 'SP-PRODUCT-005D (20270129550000, founder decision Dec 18, 2026): the exact Member Privacy Notice versions the founder approved as covering the leaderboard (display name, ranking, approximate Connection Points, movement, rising and My Clique). A member is shown in, or can read, Community Champions only after accepting exactly one of them. Empty until the founder records one; changed only through ops.set_champions_privacy_versions (recorded in ops.champions_privacy_version_events).';
    alter table ops.champions_privacy_versions enable row level security;
    revoke all on table ops.champions_privacy_versions from public, anon, authenticated, service_role;
  end if;
  if to_regclass('ops.champions_privacy_version_events') is null then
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
  end if;
end $do$;

-- The founder's setter (SQL Editor only), exactly as 20270129550000 §3 wrote it.
create or replace function ops.set_champions_privacy_versions(p_actor text, p_versions text[], p_reason text)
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

-- The gate: exactly an approved version, never a number (as 20270129550000 §4 wrote it).
create or replace function sim.champions_privacy_approved(p_member uuid)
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
-- 2. Referral points on no board (founder decision Dec 18, 2026), as 20270130100000 §1 to §3 wrote it: the source
--    categories (data, fail closed), their history and the founder's setter, and sim.champions_counted_entries without
--    the excluded sources (the earlier function kept as sim.champions_counted_entries_all, unchanged). Each step only
--    where it has not happened: on Staging all of it exists and nothing here runs.

do $do$
begin
  if to_regclass('sim.champions_source_categories') is null then
    create table sim.champions_source_categories (
      earning_source  text primary key check (earning_source ~ '^[a-z][a-z0-9_]{0,62}$'),
      category        text not null check (category in ('supporter', 'creator', 'overall', 'excluded')),
      set_by          text not null check (char_length(set_by) between 1 and 100 and strpos(set_by, '@') = 0),
      set_at          timestamptz not null default pg_catalog.now(),
      reason          text not null check (char_length(reason) between 1 and 500)
    );
    comment on table sim.champions_source_categories is 'SP-PRODUCT-005D (20270130100000, founder decisions Dec 18, 2026): the leaderboard category of each earning source (the loyalty ledger''s earning_source, or the legacy ledger''s counted action): supporter (Top Supporters and Overall), creator (Top Creators and Overall), overall (Overall only) or excluded (no board at all: referral points, founder decision Dec 18). A source with no row counts on no category board (fail closed) and in Overall only as before. Changed only through ops.set_champions_source_category (recorded in sim.champions_source_category_events).';
    alter table sim.champions_source_categories enable row level security;
    revoke all on table sim.champions_source_categories from public, anon, authenticated, service_role;

    insert into sim.champions_source_categories (earning_source, category, set_by, reason) values
      -- Today's sources (20270129300000 earning_source; the legacy ledger's counted actions, 20270126500000).
      ('view', 'supporter', 'migration:20270130100000', 'The member''s own qualified views (base and bonus, including earlier Boost and Boost Plus).'),
      ('creator_share', 'creator', 'migration:20270130100000', 'The creator side of a qualified view of the member''s post, or the original creator''s share of a reaction to it.'),
      ('reaction_share', 'creator', 'migration:20270130100000', 'The reaction author''s share of a qualified view of the reaction.'),
      ('qualified_referral', 'excluded', 'migration:20270130100000', 'Founder decision Dec 18, 2026: referral points count on no leaderboard board (individual referral activity is never shown).'),
      ('own_audience_referral', 'excluded', 'migration:20270130100000', 'Founder decision Dec 18, 2026: referral points count on no leaderboard board (individual referral activity is never shown).'),
      ('feedback_recognition', 'overall', 'migration:20270130100000', 'Feedback recognition counts in Overall only (F1).'),
      -- The revised engine's sources (SP-PRODUCT-005I revised, 20270130000000).
      ('supporter', 'supporter', 'migration:20270130100000', 'Revised engine: the member''s own qualified engagement (viewer award).'),
      ('creator', 'creator', 'migration:20270130100000', 'Revised engine: qualified engagement received on the member''s original post.'),
      ('reaction_original_share', 'creator', 'migration:20270130100000', 'Revised engine: the original creator''s half of a reaction''s creator side.'),
      ('reaction_author_share', 'creator', 'migration:20270130100000', 'Revised engine: the reaction author''s half (or all of it once the original is gone).'),
      ('referral', 'excluded', 'migration:20270130100000', 'Founder decision Dec 18, 2026: referral points count on no leaderboard board (individual referral activity is never shown).'),
      ('legacy', 'overall', 'migration:20270130100000', 'Revised engine: points under earlier rules count in Overall only (F1).');
  end if;
  if to_regclass('sim.champions_source_category_events') is null then
    create table sim.champions_source_category_events (
      id               bigint generated always as identity primary key,
      changed_at       timestamptz not null default pg_catalog.now(),
      changed_by       text not null,
      reason           text not null,
      earning_source   text not null,
      before_category  text,
      after_category   text,
      db_session_user  text not null default session_user
    );
    comment on table sim.champions_source_category_events is 'SP-PRODUCT-005D (20270130100000): every change to the leaderboard category of an earning source (sim.champions_source_categories), with who, why, before and after (null: unmapped). Append-only.';
    alter table sim.champions_source_category_events enable row level security;
    revoke all on table sim.champions_source_category_events from public, anon, authenticated, service_role;
    create trigger champions_source_category_events_no_update
    before update or delete on sim.champions_source_category_events
    for each row execute function ops.history_append_only();
    create trigger champions_source_category_events_no_truncate
    before truncate on sim.champions_source_category_events
    for each statement execute function ops.history_append_only();
  end if;
end $do$;

create or replace function ops.set_champions_source_category(p_actor text, p_source text, p_category text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source text := pg_catalog.btrim(p_source);
  v_before text;
begin
  if p_actor is null or char_length(pg_catalog.btrim(p_actor)) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Give a label for who is making the change (no email address).';
  end if;
  if p_reason is null or char_length(pg_catalog.btrim(p_reason)) not between 1 and 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if v_source is null or v_source !~ '^[a-z][a-z0-9_]{0,62}$' then
    raise exception 'invalid_source' using errcode = 'P0001';
  end if;
  if p_category is not null and p_category not in ('supporter', 'creator', 'overall', 'excluded') then
    raise exception 'invalid_category' using errcode = 'P0001', detail = 'supporter, creator, overall, excluded, or null to unmap.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('splitpost:champions_source_categories'));
  v_before := (select c.category from sim.champions_source_categories c where c.earning_source = v_source);
  if p_category is null then
    delete from sim.champions_source_categories c where c.earning_source = v_source;
  else
    insert into sim.champions_source_categories (earning_source, category, set_by, reason)
    values (v_source, p_category, pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason))
    on conflict (earning_source) do update
      set category = excluded.category, set_by = excluded.set_by, set_at = pg_catalog.now(), reason = excluded.reason;
  end if;
  insert into sim.champions_source_category_events (changed_by, reason, earning_source, before_category, after_category)
  values (pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason), v_source, v_before, p_category);
  return pg_catalog.jsonb_build_object('earning_source', v_source, 'before', v_before, 'after', p_category);
end;
$$;
comment on function ops.set_champions_source_category(text, text, text, text) is 'SP-PRODUCT-005D (20270130100000): founder only (SQL Editor). Sets the leaderboard category of one earning source (supporter, creator, overall or excluded; null unmaps it: no category board, Overall as before), with a label for the actor (no email address) and a reason; recorded in sim.champions_source_category_events. Takes effect at the next Champions refresh.';
revoke all on function ops.set_champions_source_category(text, text, text, text) from public, anon, authenticated, service_role;

do $do$
begin
  if to_regprocedure('sim.champions_counted_entries_all(timestamptz)') is null then
    alter function sim.champions_counted_entries(timestamptz) rename to champions_counted_entries_all;
    -- The renamed function keeps its own comment, source and privileges.
    execute pg_catalog.format($f$
create function sim.champions_counted_entries(p_since timestamptz)
returns %s
language sql
stable
security definer
set search_path = ''
as $b$
  select e.*
  from sim.champions_counted_entries_all(p_since) e
  where not exists (select 1 from sim.champions_source_categories c where c.earning_source = e.category and c.category = 'excluded');
$b$$f$, pg_catalog.pg_get_function_result('sim.champions_counted_entries_all(timestamptz)'::regprocedure));
    comment on function sim.champions_counted_entries(timestamptz) is 'Community Champions (20270126500000; 20270130100000): every counted entry confirmed since p_since (sim.champions_counted_entries_all), without entries whose source is excluded from every leaderboard board (sim.champions_source_categories: referral points, founder decision Dec 18, 2026). Read by sim.champions_refresh. Reads the ledgers only. Server use only.';
    revoke all on function sim.champions_counted_entries(timestamptz) from public, anon, authenticated, service_role;
    revoke all on function sim.champions_counted_entries_all(timestamptz) from public, anon, authenticated, service_role;
  end if;
end $do$;

-- ---------------------------------------------------------------------------
-- 3. The approved extra row fields and their history (as 20270131400000 §1 wrote them), created only where absent.

do $do$
begin
  if to_regclass('ops.champions_board_fields') is null then
    create table ops.champions_board_fields (
      field        text primary key check (field in ('member_id', 'interest')),
      approved_at  timestamptz not null default pg_catalog.now(),
      approved_by  text not null check (char_length(approved_by) between 1 and 100 and strpos(approved_by, '@') = 0),
      reason       text not null check (char_length(reason) between 1 and 500)
    );
    comment on table ops.champions_board_fields is 'Premium redesign v8 (20270131400000, founder decision Dec 25, 2026): the extra fields the founder approved for Community Champions rows (member_id: for the public profile photo; interest: the public posting topic label), beside the approved privacy versions (ops.champions_privacy_versions). Changed only through ops.set_champions_board_fields (recorded in ops.champions_board_fields_events).';
    alter table ops.champions_board_fields enable row level security;
    revoke all on table ops.champions_board_fields from public, anon, authenticated, service_role;
  end if;
  if to_regclass('ops.champions_board_fields_events') is null then
    create table ops.champions_board_fields_events (
      id               bigint generated always as identity primary key,
      changed_at       timestamptz not null default pg_catalog.now(),
      changed_by       text not null,
      reason           text not null,
      before_fields    jsonb not null,
      after_fields     jsonb not null,
      db_session_user  text not null default session_user
    );
    comment on table ops.champions_board_fields_events is 'Premium redesign v8 (20270131400000): every change to the extra Champions row fields (ops.champions_board_fields), with who, why, before and after. Append-only.';
    alter table ops.champions_board_fields_events enable row level security;
    revoke all on table ops.champions_board_fields_events from public, anon, authenticated, service_role;
    create trigger champions_board_fields_events_no_update
    before update or delete on ops.champions_board_fields_events
    for each row execute function ops.history_append_only();
    create trigger champions_board_fields_events_no_truncate
    before truncate on ops.champions_board_fields_events
    for each statement execute function ops.history_append_only();
  end if;
end $do$;

create or replace function ops.set_champions_board_fields(p_actor text, p_fields text[], p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_new text[] := coalesce((select pg_catalog.array_agg(distinct pg_catalog.btrim(x)) from pg_catalog.unnest(p_fields) x), '{}');
begin
  if p_actor is null or char_length(pg_catalog.btrim(p_actor)) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Give a label for who is making the change (no email address).';
  end if;
  if p_reason is null or char_length(pg_catalog.btrim(p_reason)) not between 1 and 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_catalog.unnest(v_new) x where x is null or x not in ('member_id', 'interest')) then
    raise exception 'invalid_field' using errcode = 'P0001', detail = 'Each field must be member_id or interest.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('splitpost:champions_board_fields'));
  v_before := coalesce((select pg_catalog.jsonb_agg(f.field order by f.field) from ops.champions_board_fields f), '[]'::jsonb);
  delete from ops.champions_board_fields f where not (f.field = any (v_new));
  insert into ops.champions_board_fields (field, approved_by, reason)
  select x, pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason) from pg_catalog.unnest(v_new) x
  on conflict (field) do nothing;
  v_after := coalesce((select pg_catalog.jsonb_agg(f.field order by f.field) from ops.champions_board_fields f), '[]'::jsonb);
  insert into ops.champions_board_fields_events (changed_by, reason, before_fields, after_fields)
  values (pg_catalog.btrim(p_actor), pg_catalog.btrim(p_reason), v_before, v_after);
  return v_after;
end;
$$;
comment on function ops.set_champions_board_fields(text, text[], text) is 'Premium redesign v8 (20270131400000): founder only (SQL Editor). Sets the whole list of extra Champions row fields (member_id, interest; an empty or null list approves none), with a label for the actor (no email address) and a reason; recorded in ops.champions_board_fields_events. A field kept keeps its first approval. Returns the approved fields.';
revoke all on function ops.set_champions_board_fields(text, text[], text) from public, anon, authenticated, service_role;

-- The founder's decision of Dec 25, 2026 ("Allow profile photos"), recorded as 20270131400000 recorded it, only where it
-- has never been recorded (no history at all): on Staging the history exists and nothing is recorded again.
do $do$
begin
  if not exists (select 1 from ops.champions_board_fields_events) then
    perform ops.set_champions_board_fields('founder', array['member_id', 'interest'],
      'Dec 25, 2026: founder approved: member id for public avatar and interest only (the same opt-in, blocking and exclusion rules; points stay rounded).');
  end if;
end $do$;

-- ---------------------------------------------------------------------------
-- 4. The opt-in wording (as 20270131400000 §2 wrote it).

alter table social.champion_preferences add column if not exists opt_in_wording text
  check (opt_in_wording is null or opt_in_wording ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$');
comment on column social.champion_preferences.opt_in_wording is 'Premium redesign v8 (20270131400000): the opt-in wording the member accepted when they last turned Champions on (sim.champions_opt_in_wording, e.g. 2026-12-25); null for the earlier wording, an earlier client, or off.';

create or replace function sim.champions_opt_in_wording()
returns text
language sql
immutable
set search_path = ''
as $$ select '2026-12-25'::text $$;
comment on function sim.champions_opt_in_wording() is 'Premium redesign v8 (20270131400000): the current founder-approved Champions opt-in wording (Dec 25, 2026): "Let other members see your display name, profile photo, main interest, ranking, approximate Connection Points and progress. Your private activity and Clique membership stay private. You can turn this off anytime."';
revoke all on function sim.champions_opt_in_wording() from public, anon, authenticated, service_role;

create or replace function public.app_champions_opt_in()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  if not ops.feature_on('community_champions') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  return pg_catalog.jsonb_build_object(
    'opt_in_wording', sim.champions_opt_in_wording(),
    'show_in_champions', coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = v_uid), false),
    'my_opt_in_wording', (select c.opt_in_wording from social.champion_preferences c where c.member_id = v_uid and c.show_in_champions));
end;
$$;
comment on function public.app_champions_opt_in() is 'Premium redesign v8 (20270131400000), while community_champions is on: the Champions opt-in wording: opt_in_wording (the current founder-approved wording version, sim.champions_opt_in_wording), and the signed-in member''s own show_in_champions and my_opt_in_wording (the wording they accepted while shown, else null). The boards'' answers are unchanged. Members only; no-store.';
revoke all on function public.app_champions_opt_in() from public, anon;
grant execute on function public.app_champions_opt_in() to authenticated;

-- The earlier client: unchanged in effect, and it records no wording (it shows the earlier text).
create or replace function public.app_champions_set_show(p_show boolean)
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
  insert into social.champion_preferences (member_id, show_in_champions, updated_at, opt_in_wording)
  values (v_uid, p_show, pg_catalog.now(), null)
  on conflict (member_id) do update set show_in_champions = excluded.show_in_champions, updated_at = excluded.updated_at,
                                        opt_in_wording = null;
  return pg_catalog.jsonb_build_object('show_in_champions', p_show);
end;
$$;
comment on function public.app_champions_set_show(boolean) is 'Community Champions (20270126500000), while community_champions is on: the signed-in member''s own choice to appear (show_in_champions, default false). Takes effect on the next app_champions call (no refresh needed). Since 20270131400000 it records no opt-in wording (the earlier client''s text); app_champions_set_show(boolean, text) records the current one.';
revoke all on function public.app_champions_set_show(boolean) from public, anon;
grant execute on function public.app_champions_set_show(boolean) to authenticated;


create or replace function public.app_champions_set_show(p_show boolean, p_wording text)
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
  if p_show is null or (p_show and p_wording is distinct from sim.champions_opt_in_wording()) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into social.champion_preferences (member_id, show_in_champions, updated_at, opt_in_wording)
  values (v_uid, p_show, pg_catalog.now(), case when p_show then p_wording end)
  on conflict (member_id) do update set show_in_champions = excluded.show_in_champions, updated_at = excluded.updated_at,
                                        opt_in_wording = excluded.opt_in_wording;
  return pg_catalog.jsonb_build_object('show_in_champions', p_show, 'opt_in_wording', case when p_show then p_wording end);
end;
$$;
comment on function public.app_champions_set_show(boolean, text) is 'Premium redesign v8 (20270131400000), while community_champions is on: the signed-in member''s own choice to appear, recording the opt-in wording they accepted (p_wording must be the current one, sim.champions_opt_in_wording, to turn it on; turning it off records none). invalid_request otherwise.';
revoke all on function public.app_champions_set_show(boolean, text) from public, anon;
grant execute on function public.app_champions_set_show(boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. One row's approved extras (as 20270131400000 §3 wrote it).

create or replace function sim.champions_row_extras(p_member uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_member is null
      or not exists (select 1 from social.champion_preferences c
                     where c.member_id = p_member and c.show_in_champions and c.opt_in_wording = sim.champions_opt_in_wording())
      or exists (select 1 from social.profile_details d where d.user_id = p_member and d.hidden_at is not null) then '{}'::jsonb
    else pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
      'member_id', case when exists (select 1 from ops.champions_board_fields f where f.field = 'member_id') then p_member end,
      'interest', case when exists (select 1 from ops.champions_board_fields f where f.field = 'interest') then (
        select s.label from social.creator_topics c join social.topics s on s.slug = c.topic and s.active
        where c.user_id = p_member order by s.sort_order limit 1) end))
  end;
$$;
comment on function sim.champions_row_extras(uuid) is 'Premium redesign v8 (20270131400000): the extra fields of one Community Champions row the boards already list: member_id (for the public profile photo) and interest (the label of the member''s first public posting topic, as on their profile), only when the member opted in under the current wording (social.champion_preferences.opt_in_wording = sim.champions_opt_in_wording()), the field is approved (ops.champions_board_fields) and the profile is not hidden by a moderator. Reads no points. Server use only.';
revoke all on function sim.champions_row_extras(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. The Weekly, Monthly and All-time board behind the approved notice, with other members' points rounded and the
--    approved extras: sim.champions_board as 20270131400000 left it plus the adult check the period board has
--    (ops.adult_attested for the caller and for every row; founder decision Dec 25, 2026: a member who has not
--    confirmed they are 18 or older never appears and sees an empty board), and public.app_champions exactly as
--    20270129550000 wrote it. On Staging this is the one function this migration changes: the two adult checks.

CREATE OR REPLACE FUNCTION sim.champions_board(p_uid uuid, p_period text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with caller as (
    -- The caller's own current choice, and whether the caller is an eligible signed-in member now who accepted an
    -- approved privacy version.
    select coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false) as show,
           not ops.champions_excluded(p_uid) and ops.adult_attested(p_uid) and sim.champions_privacy_approved(p_uid) as ok,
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
      and ops.adult_attested(t.member_id)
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
    'rows', coalesce((select pg_catalog.jsonb_agg((pg_catalog.jsonb_build_object('position', r.position, 'display_name', r.display_name, 'points', r.points)
                                                   || sim.champions_row_extras(r.member_id))
                                                  order by r.position)
                      from ranked r where r.position <= 50), '[]'::jsonb));
$function$;
comment on function sim.champions_board(uuid, text) is 'SP-PRODUCT-005D (20270129550000): the Weekly, Monthly or All-time Community Champions board one caller may see now (see public.app_champions). Every opt-in, access, exclusion, approved privacy version (sim.champions_privacy_approved) and block check is read live; positions over the visible rows only, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact. Server use only. Since 20270131400000 each listed row also carries sim.champions_row_extras (member_id, interest: opt-ins under the current wording only). Since 20270131700000 the caller and every listed member must have confirmed they are 18 or older (ops.adult_attested), as on the period board.';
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
-- 7. The daily refresh (founder decision Dec 25, 2026): 05:53 UTC with pg_cron, the job Staging runs
--    (docs/sp-ux-002/v1.3/staging/01-staging-v13-activate.sql: ux13-champions-refresh, '53 5 * * *',
--    'select sim.champions_refresh()'). Scheduled only where pg_cron is installed and no job of that name exists, so a
--    database that already has it (Staging) keeps its job untouched, and a database without pg_cron (a throwaway test
--    database) applies the rest. While community_champions is off each run returns {"refreshed": false} at once and
--    writes nothing. Where pg_cron is missing the founder enables it and runs the same cron.schedule line (a notice
--    says so; supabase/tests/150_v81_champions_member.sql reports whether the job exists).

do $do$
begin
  if to_regnamespace('cron') is null or to_regprocedure('cron.schedule(text, text, text)') is null then
    raise notice 'pg_cron is not installed: the Champions refresh is not scheduled (enable pg_cron, then select cron.schedule(''ux13-champions-refresh'', ''53 5 * * *'', ''select sim.champions_refresh()''))';
  elsif not exists (select 1 from cron.job j where j.jobname = 'ux13-champions-refresh') then
    perform cron.schedule('ux13-champions-refresh', '53 5 * * *', 'select sim.champions_refresh()');
  end if;
end
$do$;
