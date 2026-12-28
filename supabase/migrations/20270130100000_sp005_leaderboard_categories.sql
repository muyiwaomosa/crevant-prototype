-- SP-PRODUCT-005D (Staging): the founder-approved leaderboard structure (Dec 18, 2026): Overall, Top Creators, Top
-- Supporters, Rising Members and My Clique. Held from member Production until a separate release approval; no switch is
-- turned on or off here. Client contract: src/app/api.ts (championsCategory), src/app/champions.tsx. Plan and record:
-- docs/sp-product-005/TOP-CREATORS-SUPPORTERS-ASSESSMENT.md.
--
-- Founder decisions (Dec 18, 2026) applied here:
--   * The structure: Overall (combined eligible points), Top Creators (creator-side sources), Top Supporters (supporter
--     sources), Rising Members and My Clique, under every Dec 18 privacy safeguard (20270129550000), one opt-in for all.
--   * Referral points are EXCLUDED FROM EVERY LEADERBOARD BOARD (Overall, Top Creators, Top Supporters, Rising and My
--     Clique, and the older Weekly, Monthly and All-time board): the privacy notice promises that individual referral
--     activity is never shown, and a visible 10 CP step could reveal a referral. This CHANGES Overall: approved
--     current-rule referral points (qualified_referral, own_audience_referral; the revised engine's referral) stop
--     counting at the next refresh. They still count in the member's own balance and history; nothing is written to a
--     ledger.
--
-- Otherwise Overall stays exactly as it is: sim.champions_refresh, sim.champions_period_board(uuid, text),
-- sim.champions_board, public.app_champions_period and public.app_champions are not changed.
--
--   1. sim.champions_source_categories: the leaderboard category of each earning source, as data (never a CASE over
--      today's names): supporter (Top Supporters and Overall), creator (Top Creators and Overall), overall (Overall
--      only) or excluded (no board at all). Seeded for every source the ledgers record today (the loyalty ledger's
--      earning_source view, creator_share and reaction_share; the legacy ledger's counted actions qualified_referral,
--      own_audience_referral and feedback_recognition) and the revised engine's names (supporter, creator,
--      reaction_original_share, reaction_author_share, referral, legacy). FAIL CLOSED: a source with no row counts on no
--      category board; in Overall it counts exactly when Overall counted it before. Owner only, no client privilege.
--   2. sim.champions_source_category_events and ops.set_champions_source_category(p_actor, p_source, p_category,
--      p_reason): the founder (SQL Editor only) maps, remaps or unmaps one source (null: fail closed); every change is
--      recorded with before and after, append-only.
--   3. sim.champions_counted_entries: the function of 20270126500000 (or whichever later migration last wrote it) is
--      renamed sim.champions_counted_entries_all, unchanged; sim.champions_counted_entries now returns its rows (same
--      result type, built from the renamed function's own) without those whose source is excluded. The refresh is not
--      changed and reads it as before, so referral points leave every total, every hold calculation and every board.
--   4. sim.champions_category_of(p_source): 'creators', 'supporters' or null (overall only, excluded or unknown).
--   5. sim.champions_source_entries(p_since): the counted entries with their earning source, under exactly the filters of
--      sim.champions_counted_entries_all. sim.champions_category_entries(): those on a category board, from launch, no
--      excluded account, no held week (a week held for review is held in every category until released; F4).
--   6. sim.champions_category_totals and sim.champions_category_previous_totals: points per category ('creators',
--      'supporters'), period and member, whole CP rounded down at each member's total, > 0, closed like the Overall
--      totals. Written only by two statement triggers AFTER INSERT on sim.champions_totals and
--      sim.champions_previous_totals: every time the refresh writes the Overall totals (and, while champions_periods is
--      on, the previous totals) the category totals are recomputed from the same ledgers.
--   7. sim.champions_category_board(p_uid, p_period, p_category): 'overall' returns exactly
--      sim.champions_period_board(p_uid, p_period). 'creators' and 'supporters' (Weekly, Monthly, All-time) apply every
--      Dec 18 safeguard identically: the caller and every row must have accepted exactly an approved privacy version;
--      opt-in, live access, exclusions (founder, tester, sample, team, restricted, held), 18+, blocks both ways; positions
--      within the category from the exact points; other members' points rounded to the nearest 10 (half up) from the
--      exact amount, the caller's own exact; rising within the category (F5) only with at least 10 visible members; no
--      all-time movement. Top Creators is empty below 5 other visible members (F3). My Clique ranks on Overall (F2).
--   8. public.app_champions_category(p_period, p_category default 'overall'): the member function, behind
--      community_champions and champions_periods, Cache-Control: no-store, exactly the output shape of
--      app_champions_period. app_champions_period(p_period) keeps answering Overall, so a deployed client keeps working.
--
-- Nothing here writes a ledger, award, balance, preference, privacy approval or earning rule, or changes the refresh or
-- any switch. Rollback: scripts/db/staging-rollback-sp005-leaderboard-categories.sql (tested by
-- scripts/db/rollback-sp005-leaderboard-categories-test.sh).

-- ---------------------------------------------------------------------------
-- 1 and 2. The source categories, their history and the founder's setter.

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

create function ops.set_champions_source_category(p_actor text, p_source text, p_category text, p_reason text)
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

-- ---------------------------------------------------------------------------
-- 3. Overall without the excluded sources (referral points, founder decision Dec 18).

alter function sim.champions_counted_entries(timestamptz) rename to champions_counted_entries_all;
-- The renamed function keeps its own comment, source and privileges (the rollback renames it back).
do $do$
begin
  -- The same result type as the renamed function (whole points before the revised engine, exact after it).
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
end $do$;
comment on function sim.champions_counted_entries(timestamptz) is 'Community Champions (20270126500000; 20270130100000): every counted entry confirmed since p_since (sim.champions_counted_entries_all), without entries whose source is excluded from every leaderboard board (sim.champions_source_categories: referral points, founder decision Dec 18, 2026). Read by sim.champions_refresh. Reads the ledgers only. Server use only.';
revoke all on function sim.champions_counted_entries(timestamptz) from public, anon, authenticated, service_role;
revoke all on function sim.champions_counted_entries_all(timestamptz) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. A source's category board.

create function sim.champions_category_of(p_source text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case c.category when 'creator' then 'creators' when 'supporter' then 'supporters' end
  from sim.champions_source_categories c where c.earning_source = p_source;
$$;
comment on function sim.champions_category_of(text) is 'SP-PRODUCT-005D (20270130100000): the category board an earning source counts toward: creators, supporters, or null (Overall only, excluded or unknown: fail closed). Server use only.';
revoke all on function sim.champions_category_of(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. The counted entries with their source, and those on a category board.

create function sim.champions_source_entries(p_since timestamptz)
returns table (member_id uuid, earning_source text, points numeric, confirmed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.member_id, x.earning_source, x.points, x.confirmed_at
  from (
    -- Exactly the entries the Champions counted entries (20270126500000) count, with the earning source instead of its label.
    select l.member_id, l.earning_source, l.points::numeric as points, sim.loyalty_confirmed_at(l.id) as confirmed_at
    from sim.loyalty_ledger l
    where l.reverses is null and l.points > 0
      and sim.loyalty_entry_state(l.id) in ('recognized', 'approved')
      and l.source_key not like 'loyalty:rehearsal:%'
    union all
    select l.member_id, l.action, l.points::numeric, sim.award_confirmed_at(l.id)
    from sim.points_ledger l
    where l.member_id is not null and l.reverses is null and l.points > 0
      and ((l.action in ('qualified_referral', 'own_audience_referral') and l.economy) or l.action = 'feedback_recognition')
      and coalesce((select y.status from sim.points_ledger y where y.reverses = l.id and y.status <> 'settled' order by y.id desc limit 1),
                   l.status) in ('recognized', 'approved')
      and not sim.award_held(l.id)
  ) x
  where x.confirmed_at >= p_since
    and not exists (select 1 from sim.loyalty_review_signals s
                    where s.member_id = x.member_id
                      and not exists (select 1 from sim.loyalty_signal_resolutions r where r.signal_id = s.id));
$$;
comment on function sim.champions_source_entries(timestamptz) is 'SP-PRODUCT-005D (20270130100000): the entries Champions counts (confirmed loyalty points, approved current-rule referral points, issued feedback recognition; none for a member with an open loyalty review signal), each with its earning source (the loyalty ledger''s earning_source, or the legacy ledger''s action) and exact amount. Reads the ledgers only; never writes. Server use only.';
revoke all on function sim.champions_source_entries(timestamptz) from public, anon, authenticated, service_role;

create function sim.champions_category_entries()
returns table (category text, member_id uuid, points numeric, confirmed_at timestamptz, week_start date)
language sql
stable
security definer
set search_path = ''
as $$
  select sim.champions_category_of(e.earning_source), e.member_id, e.points, e.confirmed_at, sim.champions_week_of(e.confirmed_at)
  from sim.champions_settings s
  cross join lateral sim.champions_source_entries((s.launched_on::timestamp) at time zone 'America/Toronto') e
  where s.id and s.launched_on is not null
    and sim.champions_category_of(e.earning_source) is not null
    and not ops.champions_excluded(e.member_id)
    and not exists (select 1 from sim.champions_week_holds k
                    where k.member_id = e.member_id and k.week_start = sim.champions_week_of(e.confirmed_at)
                      and k.decision is distinct from 'released');
$$;
comment on function sim.champions_category_entries() is 'SP-PRODUCT-005D (20270130100000): the entries counted on Top Creators and Top Supporters: those Champions counts (sim.champions_source_entries) from the launch date, without excluded accounts or held weeks (a week held for review, until released, is held in every category), each on the board of its source (sim.champions_category_of; Overall-only, excluded and unmapped sources on none). Read only. Server use only.';
revoke all on function sim.champions_category_entries() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. The category totals, recomputed whenever the refresh writes the Overall totals.

create table sim.champions_category_totals (
  category      text not null check (category in ('creators', 'supporters')),
  period        text not null check (period in ('week', 'month', 'all')),
  period_start  date not null,
  member_id     uuid not null references auth.users (id) on delete cascade,
  points        numeric not null check (points > 0 and points = pg_catalog.floor(points)),
  computed_at   timestamptz not null default pg_catalog.now(),
  primary key (category, period, period_start, member_id)
);
create index champions_category_totals_member on sim.champions_category_totals (member_id);
comment on table sim.champions_category_totals is 'SP-PRODUCT-005D (20270130100000): Top Creators and Top Supporters totals for this week, this month and all time (Toronto; from launch), whole CP rounded down at each member''s total. Written only by sim.champions_category_sync when the refresh writes the Overall totals. Decides only the numbers, never who is shown (sim.champions_category_board applies every check live). Members and visitors can never read it. Removed with the account.';
alter table sim.champions_category_totals enable row level security;
revoke all on table sim.champions_category_totals from public, anon, authenticated, service_role;

create table sim.champions_category_previous_totals (
  category      text not null check (category in ('creators', 'supporters')),
  period        text not null check (period in ('week', 'month')),
  period_start  date not null,
  member_id     uuid not null references auth.users (id) on delete cascade,
  points        numeric not null check (points > 0 and points = pg_catalog.floor(points)),
  computed_at   timestamptz not null default pg_catalog.now(),
  primary key (category, period, period_start, member_id)
);
create index champions_category_previous_totals_member on sim.champions_category_previous_totals (member_id);
comment on table sim.champions_category_previous_totals is 'SP-PRODUCT-005D (20270130100000): the previous week''s and month''s Top Creators and Top Supporters points, for movement only. Written only by sim.champions_category_previous_sync when the refresh writes the Overall previous totals (only while champions_periods is on); cleared at every refresh. Members and visitors can never read it. Removed with the account.';
alter table sim.champions_category_previous_totals enable row level security;
revoke all on table sim.champions_category_previous_totals from public, anon, authenticated, service_role;

create function sim.champions_category_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_week date := sim.champions_week_of(pg_catalog.now());
  v_month date := sim.champions_month_of(pg_catalog.now());
  v_launch date := (select s.launched_on from sim.champions_settings s where s.id);
begin
  -- Replaced at every refresh, like the Overall totals; the previous ones are written again (if at all) right after.
  delete from sim.champions_category_previous_totals;
  delete from sim.champions_category_totals;
  insert into sim.champions_category_totals (category, period, period_start, member_id, points)
  select x.category, x.period, x.period_start, x.member_id, x.points
  from (
    select c.category, 'week'::text as period, v_week as period_start, c.member_id, pg_catalog.floor(sum(c.points)) as points
    from sim.champions_category_entries() c where c.week_start = v_week group by c.category, c.member_id
    union all
    select c.category, 'month', v_month, c.member_id, pg_catalog.floor(sum(c.points))
    from sim.champions_category_entries() c where sim.champions_month_of(c.confirmed_at) = v_month group by c.category, c.member_id
    union all
    select c.category, 'all', v_launch, c.member_id, pg_catalog.floor(sum(c.points))
    from sim.champions_category_entries() c group by c.category, c.member_id
  ) x
  where x.points > 0 and x.period_start is not null;
  return null;
end;
$$;
comment on function sim.champions_category_sync() is 'SP-PRODUCT-005D (20270130100000): statement trigger after the refresh writes sim.champions_totals: replaces the Top Creators and Top Supporters totals (this week, this month, all time) from sim.champions_category_entries, and clears their previous totals (written again by sim.champions_category_previous_sync while champions_periods is on). Numbers only. Owner only.';
revoke all on function sim.champions_category_sync() from public, anon, authenticated, service_role;
create trigger champions_category_sync
after insert on sim.champions_totals
for each statement execute function sim.champions_category_sync();

create function sim.champions_category_previous_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_week date := sim.champions_week_of(pg_catalog.now()) - 7;
  v_month date := (sim.champions_month_of(pg_catalog.now()) - interval '1 month')::date;
begin
  delete from sim.champions_category_previous_totals;
  insert into sim.champions_category_previous_totals (category, period, period_start, member_id, points)
  select x.category, x.period, x.period_start, x.member_id, x.points
  from (
    select c.category, 'week'::text as period, v_week as period_start, c.member_id, pg_catalog.floor(sum(c.points)) as points
    from sim.champions_category_entries() c where c.week_start = v_week group by c.category, c.member_id
    union all
    select c.category, 'month', v_month, c.member_id, pg_catalog.floor(sum(c.points))
    from sim.champions_category_entries() c where sim.champions_month_of(c.confirmed_at) = v_month group by c.category, c.member_id
  ) x
  where x.points > 0;
  return null;
end;
$$;
comment on function sim.champions_category_previous_sync() is 'SP-PRODUCT-005D (20270130100000): statement trigger after the refresh writes sim.champions_previous_totals (only while champions_periods is on): replaces the previous week''s and month''s Top Creators and Top Supporters points, for movement only. Owner only.';
revoke all on function sim.champions_category_previous_sync() from public, anon, authenticated, service_role;
create trigger champions_category_previous_sync
after insert on sim.champions_previous_totals
for each statement execute function sim.champions_category_previous_sync();

-- ---------------------------------------------------------------------------
-- 7. The board, by category.

create function sim.champions_category_board(p_uid uuid, p_period text, p_category text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text := p_period;
  v_week date := sim.champions_week_of(pg_catalog.now());
  v_month date := sim.champions_month_of(pg_catalog.now());
  v_start date;
  v_prev_start date;
  v_prev_from timestamptz;
  v_show boolean;
  v_empty jsonb;
  v_board jsonb;
begin
  -- Overall: exactly the Overall board (20270129400000, founder decisions 20270129550000), unchanged.
  if p_category = 'overall' then
    return sim.champions_period_board(p_uid, p_period);
  end if;
  v_show := coalesce((select c.show_in_champions from social.champion_preferences c where c.member_id = p_uid), false);
  v_empty := pg_catalog.jsonb_build_object('scope', p_period, 'show_in_champions', v_show, 'me', null,
                                           'rows', '[]'::jsonb, 'rising', '[]'::jsonb);
  -- Top Creators and Top Supporters: Weekly, Monthly and All-time (My Clique ranks on Overall only, F2).
  if p_category is null or p_category not in ('creators', 'supporters') or p_period is null or p_period not in ('week', 'month', 'all') then
    return v_empty;
  end if;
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
    -- Every check read live, now, whatever the totals hold: the same checks as the Overall board.
    select t.member_id, t.points, p.display_name, c.updated_at as chosen_at
    from sim.champions_category_totals t
    join public.profiles p on p.id = t.member_id and p.username is not null and p.display_name is not null
    join social.champion_preferences c on c.member_id = t.member_id and c.show_in_champions
    where t.category = p_category and t.period = v_kind and t.period_start = v_start
      and ops.member_access_active(t.member_id)
      and not ops.champions_excluded(t.member_id)
      and ops.adult_attested(t.member_id)
      and sim.champions_privacy_approved(t.member_id)
      and not exists (select 1 from social.blocks b
                      where (b.blocker_id = p_uid and b.blocked_id = t.member_id)
                         or (b.blocker_id = t.member_id and b.blocked_id = p_uid))
  ), ranked as (
    -- Positions within the category, from the exact points.
    select v.*, pg_catalog.row_number() over (order by v.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
  ), previous as (
    -- The previous ranking within the category over the same members, from stored points only; a member whose choice
    -- changed after the previous period began takes no part.
    select v.member_id,
           pg_catalog.row_number() over (order by x.points desc, v.display_name collate "C", v.member_id) as position
    from visible v
    join sim.champions_category_previous_totals x
      on x.member_id = v.member_id and x.category = p_category and x.period = v_kind and x.period_start = v_prev_start
    where v_prev_start is not null and v.chosen_at <= v_prev_from
  ), moved as (
    -- The caller's own points exact; every other member's rounded to the nearest 10, half up, from the exact amount.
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
  -- Top Creators: at least 5 other visible members, else empty (F3), like My Clique.
  select case when p_category = 'creators' and (select n.others from counts n) < 5 then v_empty else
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
comment on function sim.champions_category_board(uuid, text, text) is 'SP-PRODUCT-005D (20270130100000): the Champions board one caller may see now, by category (see public.app_champions_category). overall: exactly sim.champions_period_board(uuid, text). creators and supporters (week, month or all): the same live opt-in, access, exclusion, age, approved privacy version and block checks; positions within the category over the visible members, from the exact points; other members'' points rounded to the nearest 10 (half up), the caller''s own exact; movement from stored previous category points only; rising within the category with at least 10 visible; Top Creators empty below 5 other visible members. Server use only.';
revoke all on function sim.champions_category_board(uuid, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. The member function.

create function public.app_champions_category(p_period text, p_category text default 'overall')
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
  if p_period is null or p_period not in ('week', 'month', 'all', 'clique')
     or p_category is null or p_category not in ('overall', 'creators', 'supporters')
     or (p_period = 'clique' and p_category <> 'overall') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- Never stored by a browser, proxy or the edge (PostgREST sends this header with the response).
  perform pg_catalog.set_config('response.headers', '[{"Cache-Control": "no-store"}]', true);
  return sim.champions_category_board(v_uid, p_period, p_category);
end;
$$;
comment on function public.app_champions_category(text, text) is 'SP-PRODUCT-005D (20270130100000), while community_champions and champions_periods are on: one view of the Champions board by category: overall (the default; exactly app_champions_period), creators (Top Creators: creator-side points) or supporters (Top Supporters: supporter points), for week, month or all (clique: overall only). Exactly the shape of app_champions_period: scope, show_in_champions, me {position, points, movement}, rows {position, display_name, points, movement, rising} (top 50) and rising {display_name, gained}. Every check live on every read, the approved privacy version gate, other members'' points rounded to the nearest 10 and the caller''s own exact; Top Creators empty below 5 other visible members; rising only with at least 10; referral points on no board. Cache-Control: no-store. not_available while off.';
revoke all on function public.app_champions_category(text, text) from public, anon;
grant execute on function public.app_champions_category(text, text) to authenticated;
