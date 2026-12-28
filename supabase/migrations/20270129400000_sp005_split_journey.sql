-- SP-PRODUCT-005D (Staging): the server side of the split journey (My Split) and the Champions periods, and the
-- Conversations icon count. Behind the switches split_journey and champions_periods (both created off by
-- 20270129200000); the Conversations count only while conversations is on. Held from member Production until a
-- separate release approval. Client contract: src/app/api.ts (myPointsBySource, myAchievements, championsPeriod,
-- activitySummary), src/app/splitJourney*.ts(x), src/app/champions.tsx and src/app/activity.tsx.
-- Privacy requirements: docs/sp-product-005/LEADERBOARD-PRIVACY-ASSESSMENT.md §9 (S1 to S14), applied with the MOST
-- PRIVATE choice for each open founder question (Q1 to Q7), pending the founder's decisions:
--   Q1 My Clique = the caller and the opted-in creators in the caller's OWN Clique only (option A), never other members
--      who share them; the set is fixed at the start of the Toronto week (S9: Clique rows that were current then).
--   Q2 My Clique needs at least 5 other visible members (otherwise no rows); rising needs at least 10 visible members.
--   Q3 Reciprocity unchanged: a member who has not opted in still sees the board (as app_champions).
--   Q4 Exact points (no rounding), as approved on Dec 9.
--   Q5 No Member Privacy Notice version covers 005D yet (1.4-interim is in force; 1.5-interim, approved and unpublished,
--      does not describe movement, rising or My Clique). So the period views stay EMPTY unless a privacy version newer
--      than 1.4 is required (ops.policy_requirements) and both the caller and each listed member accepted a privacy
--      version at least that new (major.minor read as in 20270128900000). The founder must require a version that
--      describes 005D before turning champions_periods on; until then every period view answers an empty board.
--   Q6 All-time movement: none (null), and so no rising on All-time.
--
--   1. sim.champions_previous_totals: the previous Toronto week's and previous calendar month's points per member, as
--      at the refresh. Points only (never positions, names or who was shown), recomputed from the counted entries and
--      replaced at every refresh (held weeks left out, like the current totals), written only while champions_periods is
--      on (cleared otherwise), removed with the account (on delete cascade), closed to members and visitors (S11).
--   2. sim.champions_refresh: as 20270126500000 wrote it, plus the previous totals above.
--   3. public.app_champions_period(p_period): week, month, all or clique (S1 to S9, S12). Every check live on every read,
--      for rows, me, rising and the previous ranking: opt-in, active access, ops.champions_excluded (founder, tester,
--      admin, sample, synthetic, managed, official, restricted or held), ops.adult_attested, username and display name
--      present, blocks both ways, and the privacy version above. An excluded caller (founder, tester or sample) gets an
--      empty board. Positions over the visible members only, top 50; me only while the caller is shown. Movement =
--      previous position minus current position, both over the members visible now, from stored previous points; null
--      without a previous total or when the member's choice changed after the previous period began (S7); members with
--      null movement take no part in the previous ranking. Rising: at least 3 places gained, at most 3, within the rows
--      returned, only when at least 10 members are visible; places only. Exactly { scope, show_in_champions, me, rows,
--      rising }: no id, username, avatar, timestamp, category or other member's choice. Cache-Control: no-store.
--   4. public.app_my_points_by_source(): the member's confirmed points by source (split_journey on): clique_views,
--      progression, boost, creator_views, reaction_attribution, qualified_referral, feedback_recognition, legacy. The
--      live engine's earning_source where present (sim.loyalty_live_shares names the reaction attribution; a live
--      award's base points above the first level are progression) and the legacy ledger otherwise. Confirmed only: the
--      same entries the one balance counts as confirmed (pending, rejected, reversed and settled never).
--   5. public.app_my_achievements(): the member's achievements (split_journey on): levels reached (Connection Score
--      levels), the provisional qualification threshold, relationship levels reached with a creator (never named), the
--      first qualified referral, the first creator-side and reaction points, each with when it was reached from the
--      confirmed points; then the next level and the threshold still ahead. Recognition only. app_my_milestones is not
--      touched.
--   6. public.app_activity_summary: as 20270127500000 wrote it, plus conversations_unread while conversations is on:
--      the sum of social.conversation_unread over the conversations the member follows, as app_my_conversations
--      computes it (no author filter, no Notifications cut-off), for the Conversations icon. new and unread_replies (the
--      bell) are unchanged.
--
-- Nothing here writes a ledger, award, balance or earning rule, or changes app_champions, app_champions_set_show or
-- app_my_milestones. Rollback: scripts/db/staging-rollback-sp005-split-journey.sql (tested by
-- scripts/db/rollback-sp005-split-journey-test.sh).

-- ---------------------------------------------------------------------------
-- 1. The previous period's points.

create table sim.champions_previous_totals (
  period        text not null check (period in ('week', 'month')),
  period_start  date not null,
  member_id     uuid not null references auth.users (id) on delete cascade,
  points        bigint not null check (points > 0),
  computed_at   timestamptz not null default pg_catalog.now(),
  primary key (period, period_start, member_id)
);
create index champions_previous_totals_member on sim.champions_previous_totals (member_id);
comment on table sim.champions_previous_totals is 'SP-PRODUCT-005D (20270129400000): the previous Toronto week''s and previous calendar month''s counted points per member, for Champions movement only. Points only, never positions, names or who was shown; recomputed from the counted entries and replaced at every refresh (only while champions_periods is on); decides no visibility (app_champions_period applies every check live). Members and visitors can never read it. Removed with the account (on delete cascade).';
alter table sim.champions_previous_totals enable row level security;
revoke all on table sim.champions_previous_totals from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. The refresh, keeping the previous period's points.

create or replace function sim.champions_refresh()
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
  v_previous integer := 0;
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

  -- 20270129400000: the previous week's and month's points, for movement only, replaced each run (points only), and
  -- only while champions_periods is on; otherwise none are kept.
  delete from sim.champions_previous_totals;
  if ops.feature_on('champions_periods') then
    insert into sim.champions_previous_totals (period, period_start, member_id, points)
    select 'week', v_week - 7, c.member_id, sum(c.points) from pg_temp.champions_entries c where c.week_start = v_week - 7 group by c.member_id
    union all
    select 'month', (v_month - interval '1 month')::date, c.member_id, sum(c.points) from pg_temp.champions_entries c
    where sim.champions_month_of(c.confirmed_at) = (v_month - interval '1 month')::date group by c.member_id;
    get diagnostics v_previous = row_count;
  end if;
  return pg_catalog.jsonb_build_object('refreshed', true, 'week', v_week, 'month', v_month, 'launched_on', v_set.launched_on,
                                       'rows', v_rows, 'weeks_held', v_held, 'previous_rows', v_previous);
end;
$$;
comment on function sim.champions_refresh() is 'Community Champions (20270126500000; previous periods 20270129400000): recomputes this week''s, this month''s and the all-time totals (Toronto; from launch) from the counted entries, holding any week above the configured multiple of the member''s median week for founder review; while champions_periods is on also the previous week''s and month''s points (sim.champions_previous_totals, movement only). Numbers only: who is shown is decided live by public.app_champions and public.app_champions_period. Does nothing while community_champions is off. Owner only; scheduling (nightly) is an operator step.';
revoke all on function sim.champions_refresh() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The Champions periods.

-- The privacy version a member must have accepted to be shown in a period view (Q5, S12): the newest required privacy
-- version, and newer than 1.4-interim (which does not describe Champions). As major * 10000 + minor; null while no
-- privacy version is required, and then nobody is shown.
create function sim.champions_privacy_minimum()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(v.part[1]::integer * 10000 + v.part[2]::integer, 10005)
  from ops.policy_requirements r
  cross join lateral pg_catalog.regexp_match(r.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
  where r.document = 'privacy' and v.part is not null;
$$;
comment on function sim.champions_privacy_minimum() is 'SP-PRODUCT-005D (20270129400000): the lowest privacy version (major * 10000 + minor) a member must have accepted to appear in, or read, the Champions period views: the newest required privacy version and at least 1.5. Null while no privacy version is required (then the views are empty). Server use only.';
revoke all on function sim.champions_privacy_minimum() from public, anon, authenticated, service_role;

create function sim.champions_privacy_accepted(p_member uuid, p_minimum integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_minimum is not null and exists (
    select 1 from ops.policy_acceptances a
    cross join lateral pg_catalog.regexp_match(a.version, '^([0-9]{1,4})\.([0-9]{1,4})(-[a-z0-9]{1,16})?$') as v(part)
    where a.user_id = p_member and a.document = 'privacy' and v.part is not null
      and v.part[1]::integer * 10000 + v.part[2]::integer >= p_minimum);
$$;
comment on function sim.champions_privacy_accepted(uuid, integer) is 'SP-PRODUCT-005D (20270129400000): whether the member accepted a privacy version at least p_minimum (sim.champions_privacy_minimum). Server use only.';
revoke all on function sim.champions_privacy_accepted(uuid, integer) from public, anon, authenticated, service_role;

-- The board one caller may see now. Owner only: called by public.app_champions_period after its switch checks.
create function sim.champions_period_board(p_uid uuid, p_period text)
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
  v_min integer := sim.champions_privacy_minimum();
  v_empty jsonb;
  v_board jsonb;
begin
  v_show := coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false);
  v_empty := pg_catalog.jsonb_build_object('scope', p_period, 'show_in_champions', v_show, 'me', null,
                                           'rows', '[]'::jsonb, 'rising', '[]'::jsonb);
  -- The caller: an eligible member who accepted the privacy version; a founder, tester or sample caller sees nothing.
  if p_uid is null or v_min is null or ops.champions_excluded(p_uid) or not ops.member_access_active(p_uid)
     or not ops.adult_attested(p_uid) or not sim.champions_privacy_accepted(p_uid, v_min) then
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
      and sim.champions_privacy_accepted(t.member_id, v_min)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
      -- My Clique (Q1 option A): the caller and the creators in the caller's own Clique as it was when the week began.
      and (p_period <> 'clique' or t.member_id = p_uid
           or exists (select 1 from social.clique_members m
                      where m.fan_id = p_uid and m.creator_id = t.member_id
                        and m.added_at <= v_clique_at and (m.removed_at is null or m.removed_at > v_clique_at)))
  ), ranked as (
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
    select r.member_id, r.display_name, r.points, r.position, (pv.position - r.position)::integer as movement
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
comment on function sim.champions_period_board(uuid, text) is 'SP-PRODUCT-005D (20270129400000): the Champions period board one caller may see now (see public.app_champions_period). Every opt-in, access, exclusion, age, privacy version and block check is read live; positions over the visible members only; movement from stored previous points only. Server use only.';
revoke all on function sim.champions_period_board(uuid, text) from public, anon, authenticated, service_role;

create function public.app_champions_period(p_period text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('community_champions') or not ops.feature_on('champions_periods') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_period is null or p_period not in ('week', 'month', 'all', 'clique') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- S2: never stored by a browser, proxy or the edge (PostgREST sends this header with the response).
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  return sim.champions_period_board(v_uid, p_period);
end;
$$;
comment on function public.app_champions_period(text) is 'SP-PRODUCT-005D (20270129400000), while community_champions and champions_periods are on: the Champions board for week, month, all or clique, with movement and rising members. Exactly scope, show_in_champions, me {position, points, movement} and rows {position, display_name, points, movement, rising} (top 50) and rising {display_name, gained} (places). Every check live on every read; founder, sample and test accounts never shown and an excluded caller gets an empty board; My Clique is the caller and the creators in their own Clique (at least 5 others, else empty); empty until a privacy version newer than 1.4 is required and accepted. Cache-Control: no-store. not_available while off.';
revoke all on function public.app_champions_period(text) from public, anon;
grant execute on function public.app_champions_period(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Points by source.

-- A member's confirmed entries of both ledgers, with the source key and when each was confirmed. Confirmed is what the
-- one balance counts as confirmed (sim.loyalty_points_balance): loyalty entries recognized or approved now, legacy
-- entries recognized or approved now and not settled.
create function sim.split_journey_entries(p_member uuid)
returns table (source text, points bigint, confirmed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with first_level as (select s.level_points[1] as points from sim.loyalty_live_settings s where s.id),
  loyal as (
    select l.id, l.component, l.points, l.award_id,
           exists (select 1 from sim.loyalty_live_shares s where s.award_id = l.award_id) as live
    from sim.loyalty_ledger l
    where l.member_id = p_member and l.reverses is null and l.points > 0
      and sim.loyalty_entry_state(l.id) in ('recognized', 'approved')
  )
  -- A qualified view of the member's own: under the live engine (an award with a creator side record), the first level's
  -- points are the Clique view and the rest is relationship progression; before it, the base points are the Clique view.
  select 'clique_views', case when y.live then least(y.points, coalesce((select f.points from first_level f), y.points))
                              else y.points end::bigint, sim.loyalty_confirmed_at(y.id)
  from loyal y where y.component = 'base'
  union all
  select 'progression', (y.points - least(y.points, coalesce((select f.points from first_level f), y.points)))::bigint, sim.loyalty_confirmed_at(y.id)
  from loyal y where y.component = 'base' and y.live
  union all
  select 'boost', y.points::bigint, sim.loyalty_confirmed_at(y.id) from loyal y where y.component = 'bonus'
  union all
  -- The creator side: the reaction attribution (the reaction author's share, or the original creator's share of a
  -- reaction to their post), else views of the member's posts.
  select case when y.component = 'reaction_share'
                or exists (select 1 from sim.loyalty_live_shares s
                           where s.award_id = y.award_id and s.attribution <> 'post' and s.original_creator_id = p_member)
              then 'reaction_attribution' else 'creator_views' end,
         y.points::bigint, sim.loyalty_confirmed_at(y.id)
  from loyal y where y.component in ('creator_share', 'reaction_share')
  union all
  select case when l.action in ('qualified_referral', 'own_audience_referral') and l.economy then 'qualified_referral'
              when l.action = 'feedback_recognition' then 'feedback_recognition'
              else 'legacy' end,
         l.points::bigint, sim.award_confirmed_at(l.id)
  from sim.points_ledger l
  where l.member_id = p_member and l.reverses is null and l.points > 0 and l.status <> 'settled'
    and sim.award_state(l.id) in ('recognized', 'approved');
$$;
comment on function sim.split_journey_entries(uuid) is 'SP-PRODUCT-005D (20270129400000): a member''s confirmed entries of both ledgers with their source key (clique_views, progression, boost, creator_views, reaction_attribution, qualified_referral, feedback_recognition, legacy) and confirmation time. Read only. Server use only.';
revoke all on function sim.split_journey_entries(uuid) from public, anon, authenticated, service_role;

create function sim.split_journey_sources(p_member uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with k (source, label, side, ord) as (values
    ('clique_views', 'Qualified views of your Clique', 'audience', 1), ('progression', 'Relationship progression', 'audience', 2),
    ('boost', 'Weekly Boost', 'audience', 3), ('creator_views', 'Views of your posts', 'creator', 4),
    ('reaction_attribution', 'Reactions (50/50 Split)', 'creator', 5), ('qualified_referral', 'Referrals', 'other', 6),
    ('feedback_recognition', 'Feedback recognition', 'other', 7), ('legacy', 'Earlier rules', 'other', 8)),
  t as (select e.source, sum(e.points)::bigint as points from sim.split_journey_entries(p_member) e group by e.source)
  select pg_catalog.jsonb_build_object('sources', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key', k.source, 'label', k.label, 'side', k.side, 'points', t.points) order by k.ord)
    from k join t on t.source = k.source where t.points > 0), '[]'::jsonb));
$$;
comment on function sim.split_journey_sources(uuid) is 'SP-PRODUCT-005D (20270129400000): { sources: [{key, label, side, points}] }, confirmed points only, sources with points only. Server use only.';
revoke all on function sim.split_journey_sources(uuid) from public, anon, authenticated, service_role;

create function public.app_my_points_by_source()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('split_journey') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  return sim.split_journey_sources(v_uid);
end;
$$;
comment on function public.app_my_points_by_source() is 'SP-PRODUCT-005D (20270129400000), while split_journey is on: the signed-in member''s own confirmed Connection Points by source, { sources: [{key, label, side, points}] } (keys clique_views, progression, boost, creator_views, reaction_attribution, qualified_referral, feedback_recognition, legacy). Points only, never money. not_available while off.';
revoke all on function public.app_my_points_by_source() from public, anon;
grant execute on function public.app_my_points_by_source() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Achievements.

create function sim.split_journey_achievements(p_member uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with e as (
    select x.source, x.points, x.confirmed_at,
           sum(x.points) over (order by x.confirmed_at, x.source rows between unbounded preceding and current row) as running
    from sim.split_journey_entries(p_member) x where x.confirmed_at is not null
  ),
  total as (select coalesce(sum(e.points), 0) as points from e),
  q as (select s.qualification_threshold as threshold, s.threshold_provisional as provisional from sim.loyalty_live_settings s where s.id),
  lv as (
    select l.level, l.name, l.threshold from sim.connection_levels l
    where l.version = (sim.connection_settings()).version and l.threshold > 0
      and l.threshold is distinct from (select q.threshold from q)
  ),
  items as (
    -- Levels and the threshold reached: when the confirmed running total first reached them.
    select 'level_' || lv.level as key, 'Reached ' || lv.name as title, 'level' as kind,
           (select min(e.confirmed_at) from e where e.running >= lv.threshold) as achieved_at, lv.threshold::bigint as points
    from lv
    union all
    select 'qualification', 'Reached ' || pg_catalog.to_char(q.threshold, 'FM999,999,999') || ' CP'
                            || case when q.provisional then ' (provisional threshold)' else '' end,
           'qualification', (select min(e.confirmed_at) from e where e.running >= q.threshold), q.threshold::bigint
    from q
    union all
    -- Relationship levels the member reached with a creator (the creator is never named), from confirmed live awards.
    select 'relationship_' || s.level, 'Reached ' || min(s.level_name) || ' with a creator', 'relationship', min(s.created_at), null::bigint
    from sim.loyalty_live_shares s
    where s.viewer_id = p_member and s.level > 1 and sim.loyalty_award_state(s.award_id) in ('issued', 'recognized', 'approved')
    group by s.level
    union all
    select 'first_referral', 'First qualified referral', 'referral', min(e.confirmed_at), null::bigint
    from e where e.source = 'qualified_referral' having count(*) > 0
    union all
    select 'first_creator_points', 'First points from views of your posts', 'creator', min(e.confirmed_at), null::bigint
    from e where e.source = 'creator_views' having count(*) > 0
    union all
    select 'first_reaction_points', 'First points from a reaction (50/50 Split)', 'creator', min(e.confirmed_at), null::bigint
    from e where e.source = 'reaction_attribution' having count(*) > 0
  ),
  achieved as (select * from items i where i.achieved_at is not null),
  -- Still ahead: the next level and the threshold, nearest first.
  ahead as (select * from items i where i.achieved_at is null and i.kind in ('level', 'qualification') order by i.points limit 2)
  select coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key', x.key, 'title', x.title, 'kind', x.kind,
                                                                           'achieved_at', x.achieved_at, 'points', x.points)
                                               order by x.reached desc, x.achieved_at desc nulls last, x.points)
                   from (select a.*, true as reached from achieved a
                         union all
                         select h.*, false from (select * from ahead h0 where h0.kind = 'level' order by h0.points limit 1) h
                         union all
                         select h.*, false from (select * from ahead h0 where h0.kind = 'qualification') h) x), '[]'::jsonb);
$$;
comment on function sim.split_journey_achievements(uuid) is 'SP-PRODUCT-005D (20270129400000): a member''s achievements from their confirmed points: levels and the (provisional) threshold reached, relationship levels reached with a creator (never named), the first qualified referral, the first creator-side and reaction points; then the next level and the threshold still ahead (achieved_at null). Recognition only. Server use only.';
revoke all on function sim.split_journey_achievements(uuid) from public, anon, authenticated, service_role;

create function public.app_my_achievements()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('split_journey') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  return sim.split_journey_achievements(v_uid);
end;
$$;
comment on function public.app_my_achievements() is 'SP-PRODUCT-005D (20270129400000), while split_journey is on: the signed-in member''s own achievements, [{key, title, kind, achieved_at, points}] (achieved first, newest first, then what is still ahead with achieved_at null). Recognition only, never worth points. not_available while off. (app_my_milestones is onboarding''s and unchanged.)';
revoke all on function public.app_my_achievements() from public, anon;
grant execute on function public.app_my_achievements() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The Conversations icon count.

create or replace function public.app_activity_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_seen timestamptz;
  v_out jsonb;
begin
  if not ops.feature_on('activity_centre') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  select s.seen_at into v_seen from social.activity_seen s where s.member_id = v_uid;
  v_out := pg_catalog.jsonb_build_object(
    -- At most 100 are counted: the bell shows 99+ beyond that.
    'new', (select pg_catalog.count(*) from social.activity_items(v_uid, null, 100) i where v_seen is null or i.at > v_seen),
    -- 20270127500000: only what Notifications does not list (conversations on other members' posts, not replies to the
    -- member or mentions of them), and only since Notifications was last opened, so each thing counts once and opening
    -- Notifications clears the bell.
    'unread_replies', case when ops.feature_on('conversations') then coalesce((
       select pg_catalog.sum(social.bell_unread_after(v_uid, s.id, v_seen))
       from pg_catalog.jsonb_array_elements(public.app_my_conversations(50)) c
       join social.posts s on s.id = (c ->> 'post_id')::uuid and s.author_id <> v_uid), 0)
       else 0 end);
  -- 20270129400000: the Conversations icon's own count, every unread comment in the conversations the member follows as
  -- Conversations shows them (no author filter, no Notifications cut-off); reading a conversation clears its part.
  if ops.feature_on('conversations') then
    v_out := v_out || pg_catalog.jsonb_build_object('conversations_unread', coalesce((
      select pg_catalog.sum((c ->> 'unread')::bigint) from pg_catalog.jsonb_array_elements(public.app_my_conversations(50)) c), 0));
  end if;
  return v_out;
end;
$$;
comment on function public.app_activity_summary() is 'Package E (20270127300000, corrected 20270127500000; 20270129400000): the bell''s counts, each thing once: notifications since the member last opened Notifications (at most 100 counted), and unread comments since then in followed conversations on other members'' posts that Notifications does not list (while conversations is on). Opening Notifications clears both. While conversations is on, also conversations_unread for the Conversations icon: every unread comment in the conversations the member follows (app_my_conversations), cleared by reading them, not by opening Notifications. Read with the app''s 60 second background refresh. Only while activity_centre is on.';
revoke all on function public.app_activity_summary() from public, anon;
grant execute on function public.app_activity_summary() to authenticated;
