-- SP-PRODUCT-005I revised (Staging): the revised Connection Points engine, behind the live_points switch (created off by
-- 20270129200000). Founder instruction of Dec 18, 2026 (SP-PRODUCT-005I revision: "one qualified connection, one base
-- point per participant, with greater rewards for deeper relationships"). It supersedes 20270129300000's 4/6/8/10/15 CP
-- weekly progression, its creator_share 1.000 and the CA$3 per 1,000 CP valuation. Staging implementation only: held
-- from member Production until a separate release approval; turning live_points on is the founder's own, separate
-- economic gate. No redemption, settlement, payout, valuation in member views or Production change.
-- Design: docs/sp-product-005/REVISED-ENGINE-DESIGN.md.
--
-- Switch OFF (as created): every award, balance and history answers exactly as before (loyalty-eb2-a with reading-v3 on
-- Staging): 4 CP per qualified view, Boost +4 and Boost Plus +10 weekly, referral 10, nothing for creators. Existing
-- whole-number amounts are kept exactly (an integer is stored as the same exact number) and every member answer prints
-- them as before.
--
-- Switch ON with the revised engine (sim.loyalty_cp_settings.engine = 'revised', the default):
--   1. Fixed precision. Points are exact decimal numbers with at most three decimals (thousandths of a CP): the ledger
--      and award amounts become numeric, checked to three decimals (never rounded on the way in), and the engine
--      computes in integer thousandths (milli-CP, bigint) before writing. No floating point anywhere.
--   2. Base award: one qualified engagement earns base_points (1 CP) for the viewer AND base_points for the creator side,
--      each times the relationship multiplier. Weekly Boost and Boost Plus are not awarded; the weekly levels are not
--      used; nothing stacks. Every existing qualification, eligibility (the viewer's Clique: see the design note),
--      self-reward, duplicate, integrity, review hold and emergency control applies unchanged.
--   3. Relationship multipliers by ACTIVE MONTHS of the viewer and the creator (the reaction author on a reaction):
--      1x / 1.5x / 2x / 2.5x / 3.75x at 1 / 2-3 / 4-7 / 8-11 / 12+ months (configurable). A month is active with
--      qualified engagement on at least 3 distinct days (America/Toronto) in that period; periods are rolling 30 days
--      from the relationship's first counted engagement (configurable: calendar months). The month in progress counts
--      as the next month, so a new relationship starts at 1x at once; inactive months pause, never erase; nothing is
--      multiplied retroactively. Progression belongs to the viewer and creator pair and survives leaving and rejoining
--      the Clique; engagement in the first rejoin_cooldown_days after a re-add never counts toward an active month.
--   4. Reactions: the viewer earns the full multiplied award; the creator side splits 50/50 between the original creator
--      and the reaction author (original floor(half), the author the rest, in thousandths), decided at each award from
--      the original's state then (sim.loyalty_live_attribution, which 20270129500000 may point at the one state
--      source): voluntarily deleted or account deleted 0/100, removed by moderation the original's half withheld (paid
--      to nobody), removal reversed 50/50 again for later awards only. Earlier awards never change.
--   5. Referral: exactly 10 CP once per qualified referral (20270129300000's legacy ledger guard, unchanged), never
--      multiplied; no milestone.
--   6. Separate earning sources on one ledger and one balance: supporter, creator, reaction_original_share,
--      reaction_author_share (new components), referral and the earlier rules, reported by app_my_points_by_source;
--      the member's relationships (app_my_connections) and qualification progress (app_my_qualification) for My Split.
--   7. Issuance controls counted in qualified ENGAGEMENTS a day (never CP, so multipliers never trip them): emergency
--      ceilings refuse the award (150 a viewer, 50 a viewer to one creator, the platform 3 times its trailing 28-day
--      daily average); review alerts record a founder alert and hold nothing (40 a viewer, 12 a pair, a creator
--      receiving 3 times its own trailing average). Fraud: 20270129300000's view ring rule, unchanged, and the closed
--      cluster rule (an account whose engagement is mostly reciprocal within a group that is mostly closed: every
--      further award of the account, both sides, held for the founder); neither releases on its due date by itself.
--   8. Founder only (owner, SQL editor): the shadow reconciliation (sim.loyalty_cp_reconcile), the risk and false
--      positive report (sim.loyalty_cp_risk_report), the leaderboard category totals (sim.loyalty_cp_category_totals),
--      the simulated pool (sim.loyalty_cp_pool_simulation: CA$3 per 1,000 qualified engagements, 50/50; research only).
--      Every source has exactly one leaderboard category (sim.loyalty_cp_source_category: supporter, creator, other or
--      excluded: referral points count on no board, Overall included, founder decision Dec 18, 2026), fail closed: an
--      unknown source counts in no category and no total. Champions' counted entries are exact and
--      explicitly classified (no component falls into Boost by default); Champions totals stay whole CP, rounded down
--      at each member's total, never per entry (identical while every entry is a whole number).
--   9. Qualification: one framework for creators and supporters, 500 CP by default (configurable), measured over the
--      whole membership (each member's own first 60 days reported for analytics), with account age, active days,
--      verification, policies and integrity. Eligibility is not expanded: only qualified views of posts by the viewer's
--      own Clique creators earn (as before).
--  10. Diminishing rewards stay simulation only. Redemption, settlement and payouts stay disabled.
--
-- engine = 'weekly_superseded' keeps 20270129300000's engine reachable behind the switch, for comparison and its tests;
-- changing it is the founder's recorded configuration change.
-- Rollback: scripts/db/staging-rollback-sp005-revised-engine.sql (tested by scripts/db/rollback-sp005-revised-engine-test.sh).

do $$
begin
  if to_regclass('sim.loyalty_live_shares') is null or to_regprocedure('sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer)') is null
     or not exists (select 1 from ops.feature_switches where feature = 'live_points') then
    raise exception 'the live engine (20270129300000) is missing';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Fixed precision: exact numbers with at most three decimals. Integers already stored keep their exact value.

create function sim.loyalty_cp_points(p_milli bigint)
returns numeric
language sql
immutable
strict
set search_path = ''
as $$
  select pg_catalog.trim_scale(p_milli::numeric / 1000);
$$;
revoke all on function sim.loyalty_cp_points(bigint) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_points(bigint) is 'SP-PRODUCT-005I revised (20270130000000): thousandths of a Connection Point (milli-CP) as the exact number of points, with no trailing zeros (4000 is 4, 1875 is 1.875). Exact: integer division by 1000 into numeric never rounds.';

alter table sim.loyalty_ledger alter column points type numeric using points::numeric;
alter table sim.loyalty_ledger add constraint loyalty_ledger_points_exact
  check (points = pg_catalog.trunc(points, 3) and pg_catalog.abs(points) < 100000000000);
alter table sim.loyalty_awards alter column base_points type numeric using base_points::numeric;
alter table sim.loyalty_awards add constraint loyalty_awards_base_exact
  check (base_points = pg_catalog.trunc(base_points, 3) and base_points < 100000000);
comment on column sim.loyalty_ledger.points is 'Connection Points, exact (numeric, at most three decimals: thousandths of a CP; 20270130000000). Entries written before the revised engine are whole numbers, unchanged. Never floating point.';

-- The revised components, and their earning sources.
alter table sim.loyalty_ledger drop constraint loyalty_ledger_component_check;
alter table sim.loyalty_ledger add constraint loyalty_ledger_component_check
  check (component in ('base', 'bonus', 'creator_share', 'reaction_share',
                       'supporter', 'creator', 'reaction_original_share', 'reaction_author_share'));
alter table sim.loyalty_ledger drop column earning_source;
alter table sim.loyalty_ledger
  add column earning_source text generated always as (
    case component when 'creator_share' then 'creator_share' when 'reaction_share' then 'reaction_share'
                   when 'supporter' then 'supporter' when 'creator' then 'creator'
                   when 'reaction_original_share' then 'reaction_original_share'
                   when 'reaction_author_share' then 'reaction_author_share' else 'view' end) stored;
comment on column sim.loyalty_ledger.earning_source is 'Where the points come from, derived from the component (never written). 20270129300000: view (base and bonus, including earlier Boost and Boost Plus), creator_share, reaction_share. 20270130000000 (the revised engine): supporter (the member''s own qualified engagement), creator (engagement received on the member''s original post), reaction_original_share (the original creator''s half of a reaction''s creator side), reaction_author_share (the reaction author''s half, or all of it once the original is gone). Referral points are in the legacy ledger (qualified_referral, own_audience_referral).';

-- ---------------------------------------------------------------------------
-- 2. The founder-only configuration.

create table sim.loyalty_cp_settings (
  id                        boolean primary key default true check (id),
  version                   integer not null default 1 check (version >= 1),
  engine                    text not null default 'revised' check (engine in ('revised', 'weekly_superseded')),
  base_points               integer not null default 1 check (base_points between 1 and 100),
  tier_names                text[] not null default array['New connection', 'Growing', 'Connected', 'Loyal', 'Deep connection'],
  tier_start_months         integer[] not null default array[1, 2, 4, 8, 12],
  tier_multipliers          numeric(6, 3)[] not null default array[1, 1.5, 2, 2.5, 3.75]::numeric(6, 3)[],
  active_day_minimum        integer not null default 3 check (active_day_minimum between 1 and 31),
  period_basis              text not null default 'rolling_30_days' check (period_basis in ('rolling_30_days', 'calendar_month')),
  period_days               integer not null default 30 check (period_days between 7 and 62),
  time_zone                 text not null default 'America/Toronto' check (char_length(time_zone) between 1 and 64),
  rejoin_cooldown_days      integer not null default 14 check (rejoin_cooldown_days between 0 and 365),
  history_since             timestamptz,
  qualification_threshold   integer not null default 500 check (qualification_threshold between 1 and 10000000),
  qualification_window_days integer not null default 60 check (qualification_window_days between 1 and 366),
  qualify_within_window_only boolean not null default false,
  qualify_account_age_days  integer not null default 30 check (qualify_account_age_days between 0 and 3650),
  qualify_active_days       integer not null default 8 check (qualify_active_days between 0 and 366),
  qualify_active_window_days integer not null default 30 check (qualify_active_window_days between 1 and 366),
  adaptive_infrequent       boolean not null default true,
  cluster_enabled           boolean not null default true,
  cluster_lookback_days     integer not null default 14 check (cluster_lookback_days between 1 and 90),
  cluster_min_engagements   integer not null default 20 check (cluster_min_engagements between 1 and 100000),
  cluster_min_return        integer not null default 3 check (cluster_min_return between 1 and 1000),
  cluster_min_reciprocal    numeric(4, 3) not null default 0.6 check (cluster_min_reciprocal > 0 and cluster_min_reciprocal <= 1),
  cluster_min_closure       numeric(4, 3) not null default 0.6 check (cluster_min_closure > 0 and cluster_min_closure <= 1),
  ceiling_viewer_daily      integer default 150 check (ceiling_viewer_daily > 0),
  ceiling_pair_daily        integer default 50 check (ceiling_pair_daily > 0),
  ceiling_platform_multiple numeric(6, 2) default 3 check (ceiling_platform_multiple > 0),
  ceiling_platform_floor    integer not null default 1000 check (ceiling_platform_floor > 0),
  review_viewer_daily       integer default 40 check (review_viewer_daily > 0),
  review_pair_daily         integer default 12 check (review_pair_daily > 0),
  review_creator_multiple   numeric(6, 2) default 3 check (review_creator_multiple > 0),
  review_creator_floor      integer not null default 20 check (review_creator_floor > 0),
  baseline_days             integer not null default 28 check (baseline_days between 7 and 90),
  updated_at                timestamptz not null default pg_catalog.now(),
  updated_by                text not null default 'migration',
  constraint loyalty_cp_settings_tiers check (
    pg_catalog.cardinality(tier_names) between 1 and 10
    and pg_catalog.cardinality(tier_start_months) = pg_catalog.cardinality(tier_names)
    and pg_catalog.cardinality(tier_multipliers) = pg_catalog.cardinality(tier_names)
    and tier_start_months[1] = 1 and tier_multipliers[1] = 1
    and 1 <= all (tier_multipliers) and 10 >= all (tier_multipliers)),
  constraint loyalty_cp_settings_time_zone check (time_zone in ('America/Toronto', 'UTC'))
);
comment on table sim.loyalty_cp_settings is 'SP-PRODUCT-005I revised (20270130000000): the revised Connection Points configuration, one row, founder only (ops.set_loyalty_cp_settings, recorded in sim.loyalty_cp_setting_events; no member, delegate or client role can read or set it). Defaults (founder-adopted Staging defaults, Dec 18, 2026): engine revised; base 1 CP per participant per qualified engagement; New connection / Growing / Connected / Loyal / Deep connection at 1 / 2 / 4 / 8 / 12 active months, 1 / 1.5 / 2 / 2.5 / 3.75x; an active month needs qualified engagement on 3 distinct days (America/Toronto) in a rolling 30-day period from the pair''s first qualified engagement (never re-anchored), or, for a creator who published on 1 or 2 days of the period, engagement on as many days (adaptive rule for infrequent posters); inactivity pauses, never resets; 14 days after rejoining a Clique count toward no active month; all earlier relationship history counted by the same rule; qualification 500 CP over the whole membership (the first 60 days reported), 30 days account age, 8 active days in 30; the closed cluster rule on (14 days, 20 engagements given, partners engaging back 3 times, reciprocal share and closure 60%); emergency ceilings in qualified engagements a day: 150 a viewer, 50 a viewer to one creator, the platform 3 times its trailing 28-day daily average (at least 1,000); review alerts (no hold): 40 a viewer, 12 a pair, a creator receiving 3 times its own trailing 28-day daily average (at least 20). Every value configurable; null turns a ceiling or alert off.';
insert into sim.loyalty_cp_settings (id) values (true);

create table sim.loyalty_cp_setting_events (
  id         bigint generated always as identity primary key,
  version    integer not null,
  before     jsonb not null,
  after      jsonb not null,
  actor      text not null check (actor ~ '^[a-z][a-z0-9._-]{1,39}$'),
  reason     text not null check (char_length(reason) between 3 and 300),
  changed_at timestamptz not null default pg_catalog.now()
);
comment on table sim.loyalty_cp_setting_events is 'SP-PRODUCT-005I revised (20270130000000): every change of sim.loyalty_cp_settings (before, after, the founder''s actor, the reason). Append-only. The before of the first event is version 1.';
create trigger loyalty_cp_setting_events_append_only before update or delete on sim.loyalty_cp_setting_events
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

create function ops.set_loyalty_cp_settings(p_actor text, p_reason text, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before sim.loyalty_cp_settings;
  v_after sim.loyalty_cp_settings;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if sim.loyalty_actor_authority(p_actor, 'config') is distinct from 'founder' then
    raise exception 'not_authorized' using errcode = 'P0001', detail = 'Only the founder changes the revised Connection Points configuration.';
  end if;
  if char_length(v_reason) not between 3 and 300 or p_changes is null or pg_catalog.jsonb_typeof(p_changes) <> 'object'
     or pg_catalog.jsonb_typeof(p_changes) is null or p_changes = '{}'::jsonb
     or exists (select 1 from pg_catalog.jsonb_object_keys(p_changes) k where k in ('id', 'version', 'updated_at', 'updated_by')) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select * into v_before from sim.loyalty_cp_settings s where s.id for update;
  begin
    v_after := pg_catalog.jsonb_populate_record(v_before, p_changes);
  exception when others then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'A value has the wrong type.';
  end;
  if exists (select 1 from pg_catalog.jsonb_object_keys(p_changes) k
             where not (pg_catalog.to_jsonb(v_before) ? k)) then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Unknown setting.';
  end if;
  -- Tiers start on rising months and never earn less than the tier before; multipliers are exact to thousandths.
  if (select pg_catalog.bool_and(v_after.tier_start_months[i] > v_after.tier_start_months[i - 1]
                                 and v_after.tier_multipliers[i] >= v_after.tier_multipliers[i - 1])
      from pg_catalog.generate_series(2, pg_catalog.cardinality(v_after.tier_start_months)) i) is false
     or exists (select 1 from unnest(v_after.tier_multipliers) m where m <> pg_catalog.trunc(m, 3)) then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Tiers start on rising months and never earn less than the tier before.';
  end if;
  v_after.version := v_before.version + 1;
  v_after.updated_at := pg_catalog.now();
  v_after.updated_by := p_actor;
  -- One row: replaced whole (every column, so a column added later can never be left out).
  delete from sim.loyalty_cp_settings s where s.id;
  insert into sim.loyalty_cp_settings select (v_after).*;
  insert into sim.loyalty_cp_setting_events (version, before, after, actor, reason)
  values (v_after.version, pg_catalog.to_jsonb(v_before), pg_catalog.to_jsonb(v_after), p_actor, v_reason);
  return pg_catalog.to_jsonb(v_after);
end;
$$;
revoke all on function ops.set_loyalty_cp_settings(text, text, jsonb) from public, anon, authenticated, service_role;
comment on function ops.set_loyalty_cp_settings(text, text, jsonb) is 'SQL editor, the founder''s actor only (sim.loyalty_actor_authority: founder, never a delegate): changes the revised Connection Points configuration (engine, base, tiers and multipliers, the active month rule, period basis and the adaptive rule for infrequent posters, rejoin cooldown, history mapping, qualification, the closed cluster rule, review alerts and emergency ceilings), with a reason; a new version, recorded with before and after in sim.loyalty_cp_setting_events. 20270130000000.';

create function sim.loyalty_cp_settings_current()
returns sim.loyalty_cp_settings
language sql
stable
security definer
set search_path = ''
as $$
  select s from sim.loyalty_cp_settings s where s.id;
$$;
revoke all on function sim.loyalty_cp_settings_current() from public, anon, authenticated, service_role;

-- The configuration a version had (for the reconciliation): the row while it is current, else the recorded snapshot.
create function sim.loyalty_cp_settings_version(p_version integer)
returns sim.loyalty_cp_settings
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s from sim.loyalty_cp_settings s where s.id and s.version = p_version),
    (select pg_catalog.jsonb_populate_record(null::sim.loyalty_cp_settings, e.after) from sim.loyalty_cp_setting_events e where e.version = p_version),
    (select pg_catalog.jsonb_populate_record(null::sim.loyalty_cp_settings, e.before) from sim.loyalty_cp_setting_events e
     where (e.before ->> 'version')::integer = p_version order by e.id limit 1));
$$;
revoke all on function sim.loyalty_cp_settings_version(integer) from public, anon, authenticated, service_role;

-- Whether the revised engine is in force now: live_points on and the revised engine selected.
create function sim.loyalty_cp_in_force()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select ops.feature_on('live_points') and coalesce((select s.engine = 'revised' from sim.loyalty_cp_settings s where s.id), false);
$$;
revoke all on function sim.loyalty_cp_in_force() from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_in_force() is 'SP-PRODUCT-005I revised (20270130000000): true while live_points is on and the revised engine is selected (sim.loyalty_cp_settings.engine). Read by the member views of My Split (relationships, qualification, achievements) to say whether multipliers apply now; never decides an award (sim.loyalty_award reads the switch itself).';

-- ---------------------------------------------------------------------------
-- 3. The record of each revised award (append-only; deleted with the award).

create table sim.loyalty_cp_awards (
  award_id             bigint primary key references sim.loyalty_awards (id) on delete cascade,
  viewer_id            uuid not null references auth.users (id) on delete cascade,
  post_id              uuid not null,
  creator_id           uuid references auth.users (id) on delete set null,
  qualified_at         timestamptz not null,
  relationship_start   timestamptz not null,
  period_index         integer not null check (period_index >= 0),
  credited_months      integer not null check (credited_months >= 0),
  active_months        integer not null check (active_months = credited_months + 1),
  tier                 smallint not null check (tier >= 1),
  tier_name            text not null,
  multiplier           numeric(6, 3) not null check (multiplier >= 1),
  base_points          integer not null check (base_points >= 1),
  viewer_milli         bigint not null check (viewer_milli > 0),
  creator_side_milli   bigint not null check (creator_side_milli >= 0),
  attribution          text not null check (attribution in ('post', 'reaction_active', 'original_deleted', 'original_account_deleted',
                                                            'original_removed_by_moderation', 'viewer_is_original_creator',
                                                            'original_integrity_confirmed', 'original_state_unknown')),
  original_creator_id  uuid references auth.users (id) on delete set null,
  original_post_id     uuid,
  creator_milli        bigint not null check (creator_milli >= 0),
  original_milli       bigint not null check (original_milli >= 0),
  withheld_milli       bigint not null check (withheld_milli >= 0),
  withheld_reason      text check (withheld_reason is null or withheld_reason in ('original_removed_by_moderation', 'viewer_is_original_creator',
                                                                                   'original_integrity_confirmed', 'original_state_unknown')),
  viewer_class         text not null,
  creator_class        text,
  original_class       text,
  settings_version     integer not null,
  ring                 jsonb,
  issuance             jsonb,
  rows_written         smallint not null check (rows_written between 0 and 3),
  created_at           timestamptz not null default pg_catalog.now(),
  constraint loyalty_cp_awards_viewer check (viewer_milli = base_points * multiplier * 1000),
  constraint loyalty_cp_awards_side check (creator_side_milli = viewer_milli),
  constraint loyalty_cp_awards_sum check (creator_milli + original_milli + withheld_milli = creator_side_milli),
  constraint loyalty_cp_awards_withheld check ((withheld_reason is not null) = (withheld_milli > 0))
);
comment on table sim.loyalty_cp_awards is 'SP-PRODUCT-005I revised (20270130000000): each award of the revised engine, decided once (never changed; future awards only): the relationship (its start, the period, credited and active months, tier and multiplier), the viewer''s points and the creator side in thousandths of a CP, how the creator side was attributed (an ordinary post, or a reaction and its original''s state then), the thousandths to the post''s creator, to the original creator and WITHHELD (paid to nobody) and why, the account classes (founder, test, simulated, actual), the ring and issuance evidence. Ledger rows are in sim.loyalty_ledger (supporter, creator, reaction_author_share, reaction_original_share). Append-only; deleted with the award.';
create index loyalty_cp_awards_viewer on sim.loyalty_cp_awards (viewer_id, qualified_at);
create index loyalty_cp_awards_creator on sim.loyalty_cp_awards (creator_id, qualified_at);
create index loyalty_cp_awards_original on sim.loyalty_cp_awards (original_creator_id, qualified_at) where original_creator_id is not null;
create index loyalty_cp_awards_day on sim.loyalty_cp_awards (qualified_at);
create index loyalty_awards_member_time on sim.loyalty_awards (member_id, qualified_at);
create trigger loyalty_cp_awards_append_only before update or delete on sim.loyalty_cp_awards
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

-- The closed cluster rule's flags: an account flagged holds every further award it takes part in (as viewer or creator)
-- for the founder until the founder clears the flag (ops.clear_loyalty_cp_cluster_flag); held awards are decided one by
-- one (release or decline), never reversed automatically. Flags are never deleted.
create table sim.loyalty_cp_cluster_flags (
  id           bigint generated always as identity primary key,
  account_id   uuid not null references auth.users (id) on delete cascade,
  flagged_at   timestamptz not null,
  evidence     jsonb not null,
  settings_version integer not null,
  cleared_at   timestamptz,
  cleared_by   text,
  clear_reason text,
  created_at   timestamptz not null default pg_catalog.now(),
  constraint loyalty_cp_cluster_flags_cleared check ((cleared_at is null) = (cleared_by is null) and (cleared_at is null) = (clear_reason is null))
);
comment on table sim.loyalty_cp_cluster_flags is 'SP-PRODUCT-005I revised (20270130000000): accounts flagged by the closed cluster rule (sim.loyalty_cp_cluster_eval) with the evidence then (partners, reciprocal share, closure, the window); while a flag is open every further revised award the account takes part in is held (closed_cluster) for the founder. Cleared only by the founder, with a reason (ops.clear_loyalty_cp_cluster_flag); never deleted, never an automatic reversal. Founder only.';
create unique index loyalty_cp_cluster_flags_open on sim.loyalty_cp_cluster_flags (account_id) where cleared_at is null;
create index loyalty_cp_cluster_flags_account on sim.loyalty_cp_cluster_flags (account_id, cleared_at);
create trigger loyalty_cp_cluster_flags_no_delete before delete on sim.loyalty_cp_cluster_flags
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

-- Review alerts (no hold): the first time a day a viewer, a pair or a creator passes its review threshold.
create table sim.loyalty_cp_alerts (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('viewer_daily', 'pair_daily', 'creator_received')),
  day         date not null,
  account_id  uuid not null references auth.users (id) on delete cascade,
  creator_id  uuid references auth.users (id) on delete cascade,
  award_id    bigint references sim.loyalty_awards (id) on delete set null,
  engagements integer not null,
  threshold   numeric not null,
  settings_version integer not null,
  created_at  timestamptz not null default pg_catalog.now()
);
comment on table sim.loyalty_cp_alerts is 'SP-PRODUCT-005I revised (20270130000000): review alerts for the founder, in qualified engagements a day (America/Toronto by default): a viewer above review_viewer_daily, one viewer to one creator above review_pair_daily, a creator receiving above review_creator_multiple times its own trailing daily average (at least review_creator_floor). One per kind, account (and creator) and day. An alert holds nothing. Append-only. Founder only.';
create unique index loyalty_cp_alerts_once on sim.loyalty_cp_alerts (kind, day, account_id, coalesce(creator_id, '00000000-0000-0000-0000-000000000000'::uuid));
create trigger loyalty_cp_alerts_append_only before update or delete on sim.loyalty_cp_alerts
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

do $$
declare
  t text;
begin
  foreach t in array array['sim.loyalty_cp_settings', 'sim.loyalty_cp_setting_events', 'sim.loyalty_cp_awards',
                         'sim.loyalty_cp_cluster_flags', 'sim.loyalty_cp_alerts'] loop
    execute pg_catalog.format('alter table %s enable row level security', t);
    execute pg_catalog.format('revoke all on table %s from public, anon, authenticated, service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. The revised engine's steps (server only; none callable by members).

-- The monthly period of p_at in a relationship that started at p_start: rolling periods of period_days from the start
-- (the default), or calendar months in the configuration's time zone (the start's month is period 0).
create function sim.loyalty_cp_period(p_cs sim.loyalty_cp_settings, p_start timestamptz, p_at timestamptz)
returns integer
language sql
stable
set search_path = ''
as $$
  select greatest(0, case p_cs.period_basis
    when 'calendar_month' then
      ((extract(year from p_at at time zone p_cs.time_zone) * 12 + extract(month from p_at at time zone p_cs.time_zone))
       - (extract(year from p_start at time zone p_cs.time_zone) * 12 + extract(month from p_start at time zone p_cs.time_zone)))::integer
    else pg_catalog.floor(extract(epoch from (p_at - p_start)) / (p_cs.period_days * 86400))::integer end);
$$;
revoke all on function sim.loyalty_cp_period(sim.loyalty_cp_settings, timestamptz, timestamptz) from public, anon, authenticated, service_role;

-- When period p_index of a relationship that started at p_start begins.
create function sim.loyalty_cp_period_start(p_cs sim.loyalty_cp_settings, p_start timestamptz, p_index integer)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case p_cs.period_basis
    when 'calendar_month' then
      ((pg_catalog.date_trunc('month', p_start at time zone p_cs.time_zone) + pg_catalog.make_interval(months => p_index)) at time zone p_cs.time_zone)
    else p_start + pg_catalog.make_interval(days => p_cs.period_days * p_index) end;
$$;
revoke all on function sim.loyalty_cp_period_start(sim.loyalty_cp_settings, timestamptz, integer) from public, anon, authenticated, service_role;

-- The pair's counted engagements before p_at: its awards that were issued or held (never one not awarded, declined or
-- reversed), since history_since, outside the rejoin cooldown. Earlier Clique loyalty awards (before the revision)
-- count by the same rule: relationship history mapped transparently, never converted from a weekly level.
create function sim.loyalty_cp_engagements(p_cs sim.loyalty_cp_settings, p_member uuid, p_creator uuid, p_at timestamptz)
returns table (award_id bigint, at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.qualified_at
  from sim.loyalty_awards a
  where a.member_id = p_member and a.creator_id = p_creator and a.qualified_at < p_at and a.outcome <> 'not_awarded'
    and (p_cs.history_since is null or a.qualified_at >= p_cs.history_since)
    and not exists (select 1 from sim.loyalty_ledger l where l.award_id = a.id and l.status in ('rejected', 'reversal'))
    and not exists (
      select 1 from social.clique_members m
      where m.fan_id = p_member and m.creator_id = p_creator
        and m.added_at <= a.qualified_at and a.qualified_at < m.added_at + pg_catalog.make_interval(days => p_cs.rejoin_cooldown_days)
        and exists (select 1 from social.clique_members o
                    where o.fan_id = m.fan_id and o.creator_id = m.creator_id and o.id <> m.id
                      and o.removed_at is not null and o.removed_at <= m.added_at));
$$;
revoke all on function sim.loyalty_cp_engagements(sim.loyalty_cp_settings, uuid, uuid, timestamptz) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_engagements(sim.loyalty_cp_settings, uuid, uuid, timestamptz) is 'SP-PRODUCT-005I revised (20270130000000): the viewer and creator pair''s counted qualified engagements before p_at, for active months: awards issued or held (not refused, declined or reversed), since history_since (all history by default), never within rejoin_cooldown_days after re-adding the creator to the Clique.';

-- The adaptive rule for infrequent posters: on how many distinct local days the creator published (any post, a reaction
-- included, whatever happened to it later) in [p_from, p_to).
create function sim.loyalty_cp_creator_days(p_cs sim.loyalty_cp_settings, p_creator uuid, p_from timestamptz, p_to timestamptz)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(distinct (s.created_at at time zone p_cs.time_zone)::date)::integer
  from social.posts s where s.author_id = p_creator and s.created_at >= p_from and s.created_at < p_to;
$$;
revoke all on function sim.loyalty_cp_creator_days(sim.loyalty_cp_settings, uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;

-- The relationship of a viewer and a creator at p_at (before the engagement at p_at): its start, the current period,
-- the credited (earlier active) months, the active months (credited + the month in progress), the tier and multiplier,
-- and what the next tier needs.
create function sim.loyalty_cp_relationship(p_cs sim.loyalty_cp_settings, p_member uuid, p_creator uuid, p_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_cur integer;
  v_credited integer := 0;
  v_days integer := 0;
  v_months integer;
  v_tier integer;
  v_last integer := null;
  v_adaptive integer := 0;
  v_pub integer;
  r record;
begin
  select min(e.at) into v_start from sim.loyalty_cp_engagements(p_cs, p_member, p_creator, p_at) e;
  v_start := coalesce(v_start, p_at);
  v_cur := sim.loyalty_cp_period(p_cs, v_start, p_at);
  -- Each earlier period is active with engagement on at least active_day_minimum distinct local days, or (the adaptive
  -- rule, when on) when the creator published on fewer days than that in the period (at least one) and the viewer
  -- engaged on at least as many days as the creator published.
  for r in
    select sim.loyalty_cp_period(p_cs, v_start, e.at) as k, count(distinct (e.at at time zone p_cs.time_zone)::date) as d,
           max(e.at) as last_at
    from sim.loyalty_cp_engagements(p_cs, p_member, p_creator, p_at) e
    group by 1 order by 1
  loop
    if r.k < v_cur then
      if r.d >= p_cs.active_day_minimum then
        v_credited := v_credited + 1;
        v_last := r.k;
      elsif p_cs.adaptive_infrequent then
        v_pub := sim.loyalty_cp_creator_days(p_cs, p_creator, sim.loyalty_cp_period_start(p_cs, v_start, r.k),
                                             sim.loyalty_cp_period_start(p_cs, v_start, r.k + 1));
        if v_pub between 1 and p_cs.active_day_minimum - 1 and r.d >= v_pub then
          v_credited := v_credited + 1;
          v_adaptive := v_adaptive + 1;
          v_last := r.k;
        end if;
      end if;
    elsif r.k = v_cur then
      v_days := r.d;
    end if;
  end loop;
  v_months := v_credited + 1;
  select max(i) into v_tier from pg_catalog.generate_subscripts(p_cs.tier_start_months, 1) i where p_cs.tier_start_months[i] <= v_months;
  return pg_catalog.jsonb_build_object(
    'start', v_start, 'period_basis', p_cs.period_basis, 'period_index', v_cur,
    'period_started_at', sim.loyalty_cp_period_start(p_cs, v_start, v_cur), 'period_ends_at', sim.loyalty_cp_period_start(p_cs, v_start, v_cur + 1),
    'period_active_days', v_days, 'days_needed', greatest(0, p_cs.active_day_minimum - v_days),
    'credited_months', v_credited, 'adaptive_months', v_adaptive, 'active_months', v_months, 'last_active_period', v_last,
    'tier', v_tier, 'name', p_cs.tier_names[v_tier],
    'multiplier', pg_catalog.trim_scale(p_cs.tier_multipliers[v_tier]),
    'multiplier_milli', (p_cs.tier_multipliers[v_tier] * 1000)::bigint,
    'next', case when v_tier < pg_catalog.cardinality(p_cs.tier_names) then pg_catalog.jsonb_build_object(
              'tier', v_tier + 1, 'name', p_cs.tier_names[v_tier + 1], 'multiplier', pg_catalog.trim_scale(p_cs.tier_multipliers[v_tier + 1]),
              'start_months', p_cs.tier_start_months[v_tier + 1], 'months_to_next', p_cs.tier_start_months[v_tier + 1] - v_months) end,
    'settings_version', p_cs.version);
end;
$$;
revoke all on function sim.loyalty_cp_relationship(sim.loyalty_cp_settings, uuid, uuid, timestamptz) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_relationship(sim.loyalty_cp_settings, uuid, uuid, timestamptz) is 'SP-PRODUCT-005I revised (20270130000000): the viewer and creator relationship at a moment (before an engagement then): start (the first counted engagement, kept across leaving and rejoining the Clique), the period (rolling 30 days or calendar months), its active days so far, credited months (earlier periods with engagement on at least active_day_minimum distinct days; inactive periods pause, never erase), active months (credited + the month in progress, so a new relationship is month 1), the tier, its multiplier (and in thousandths), and the next tier with the active months it still needs.';

-- How the creator side (thousandths) of one award is shared: an ordinary post all to its creator; a reaction 50/50
-- between the original creator (floor of half) and the reaction author (the rest) while the original is active, all to
-- the author once the original is voluntarily deleted or its account deleted, the original's half WITHHELD (paid to
-- nobody) while it is removed by moderation, viewed by its own creator, or after a confirmed finding about its creator.
-- p_attr is sim.loyalty_live_attribution's answer (the original's state then). Exact: the parts add up to the side.
create function sim.loyalty_cp_split(p_attr jsonb, p_side bigint)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_state text := coalesce(p_attr ->> 'attribution', 'post');
  v_half bigint := p_side / 2;
begin
  if v_state not in ('post', 'reaction_active', 'original_deleted', 'original_account_deleted', 'original_removed_by_moderation',
                     'viewer_is_original_creator', 'original_integrity_confirmed') then
    v_state := 'original_state_unknown';
  end if;
  return pg_catalog.jsonb_build_object(
    'attribution', v_state,
    'creator_milli', case when v_state in ('post', 'original_deleted', 'original_account_deleted') then p_side else p_side - v_half end,
    'original_milli', case when v_state = 'reaction_active' then v_half else 0 end,
    'withheld_milli', case when v_state in ('original_removed_by_moderation', 'viewer_is_original_creator', 'original_integrity_confirmed',
                                            'original_state_unknown') then v_half else 0 end,
    'withheld_reason', case when v_state in ('original_removed_by_moderation', 'viewer_is_original_creator', 'original_integrity_confirmed',
                                             'original_state_unknown') then v_state end,
    'original_creator', p_attr -> 'original_creator', 'original_post', p_attr -> 'original_post');
end;
$$;
revoke all on function sim.loyalty_cp_split(jsonb, bigint) from public, anon, authenticated, service_role;

-- The closed cluster rule (the economic analysis, section 8.2), for one account at p_at over the last
-- cluster_lookback_days of qualified engagements (issued or held): with at least cluster_min_engagements given, its
-- PARTNERS are the creators it engaged with who engaged with its own posts at least cluster_min_return times; its
-- reciprocal share is its engagement given to partners over all it gave; the group's closure is, of all engagement
-- received by the account and its partners, the share that came from inside that group. Both at least their minimum:
-- the evidence (else null). Genuine creators receive mostly from outside (low closure); genuine members engage mostly
-- with creators who do not engage back (low reciprocal share).
create function sim.loyalty_cp_cluster_eval(p_cs sim.loyalty_cp_settings, p_account uuid, p_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := p_at - pg_catalog.make_interval(days => p_cs.cluster_lookback_days);
  v_total integer;
  v_partners uuid[];
  v_to_partners integer;
  v_group uuid[];
  v_recv_all integer;
  v_recv_in integer;
begin
  select count(*)::integer into v_total from sim.loyalty_awards a
  where a.member_id = p_account and a.creator_id is not null and a.outcome <> 'not_awarded' and a.qualified_at > v_from and a.qualified_at <= p_at;
  if v_total < p_cs.cluster_min_engagements then
    return null;
  end if;
  select pg_catalog.array_agg(o.c), coalesce(sum(o.n), 0)::integer into v_partners, v_to_partners
  from (select a.creator_id as c, count(*) as n from sim.loyalty_awards a
        where a.member_id = p_account and a.creator_id is not null and a.outcome <> 'not_awarded'
          and a.qualified_at > v_from and a.qualified_at <= p_at
        group by a.creator_id) o
  where (select count(*) from sim.loyalty_awards b
         where b.member_id = o.c and b.creator_id = p_account and b.outcome <> 'not_awarded'
           and b.qualified_at > v_from and b.qualified_at <= p_at) >= p_cs.cluster_min_return;
  if v_partners is null or v_to_partners::numeric / v_total < p_cs.cluster_min_reciprocal then
    return null;
  end if;
  v_group := v_partners || p_account;
  select count(*)::integer, (count(*) filter (where a.member_id = any (v_group)))::integer into v_recv_all, v_recv_in
  from sim.loyalty_awards a
  where a.creator_id = any (v_group) and a.outcome <> 'not_awarded' and a.qualified_at > v_from and a.qualified_at <= p_at;
  if v_recv_all = 0 or v_recv_in::numeric / v_recv_all < p_cs.cluster_min_closure then
    return null;
  end if;
  return pg_catalog.jsonb_build_object(
    'account', p_account, 'partners', pg_catalog.to_jsonb(v_partners), 'accounts', pg_catalog.cardinality(v_group),
    'given', v_total, 'given_to_partners', v_to_partners, 'reciprocal_share', pg_catalog.round(v_to_partners::numeric / v_total, 3),
    'received', v_recv_all, 'received_inside', v_recv_in, 'closure', pg_catalog.round(v_recv_in::numeric / v_recv_all, 3),
    'from', v_from, 'to', p_at, 'settings_version', p_cs.version);
end;
$$;
revoke all on function sim.loyalty_cp_cluster_eval(sim.loyalty_cp_settings, uuid, timestamptz) from public, anon, authenticated, service_role;

-- For one engagement: the open closed cluster flags of the viewer and the creator, flagging either first when the rule
-- now holds for it (not within cluster_lookback_days of the founder clearing its last flag: that window was reviewed).
-- Null when neither is flagged (or the rule is off). Evidence for the founder only.
create function sim.loyalty_cp_cluster_check(p_cs sim.loyalty_cp_settings, p_member uuid, p_creator uuid, p_at timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_account uuid;
  v_ev jsonb;
  v_out jsonb := '[]'::jsonb;
begin
  if not p_cs.cluster_enabled then
    return null;
  end if;
  foreach v_account in array array[p_member, p_creator] loop
    continue when v_account is null;
    if not exists (select 1 from sim.loyalty_cp_cluster_flags f where f.account_id = v_account and f.cleared_at is null)
       and not exists (select 1 from sim.loyalty_cp_cluster_flags f where f.account_id = v_account
                       and f.cleared_at > pg_catalog.now() - pg_catalog.make_interval(days => p_cs.cluster_lookback_days)) then
      v_ev := sim.loyalty_cp_cluster_eval(p_cs, v_account, p_at);
      if v_ev is not null then
        insert into sim.loyalty_cp_cluster_flags (account_id, flagged_at, evidence, settings_version)
        values (v_account, p_at, v_ev, p_cs.version)
        on conflict do nothing;
      end if;
    end if;
    v_out := v_out || coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('account', f.account_id, 'flag', f.id, 'flagged_at', f.flagged_at,
                                                                'accounts', f.evidence -> 'accounts', 'reciprocal_share', f.evidence -> 'reciprocal_share',
                                                                'closure', f.evidence -> 'closure'))
      from sim.loyalty_cp_cluster_flags f where f.account_id = v_account and f.cleared_at is null), '[]'::jsonb);
  end loop;
  return case when pg_catalog.jsonb_array_length(v_out) > 0 then v_out end;
end;
$$;
revoke all on function sim.loyalty_cp_cluster_check(sim.loyalty_cp_settings, uuid, uuid, timestamptz) from public, anon, authenticated, service_role;

-- The founder clears a closed cluster flag (a reviewed false positive, or a finding dealt with): later awards are no
-- longer held by it; the awards it held stay for the founder to release or decline one by one.
create function ops.clear_loyalty_cp_cluster_flag(p_actor text, p_account uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_flag sim.loyalty_cp_cluster_flags;
begin
  if sim.loyalty_actor_authority(p_actor, 'config') is distinct from 'founder' then
    raise exception 'not_authorized' using errcode = 'P0001';
  end if;
  if char_length(v_reason) not between 3 and 300 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  update sim.loyalty_cp_cluster_flags f set cleared_at = pg_catalog.now(), cleared_by = p_actor, clear_reason = v_reason
  where f.account_id = p_account and f.cleared_at is null
  returning * into v_flag;
  if v_flag.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return pg_catalog.to_jsonb(v_flag);
end;
$$;
revoke all on function ops.clear_loyalty_cp_cluster_flag(text, uuid, text) from public, anon, authenticated, service_role;
comment on function ops.clear_loyalty_cp_cluster_flag(text, uuid, text) is 'SQL editor, the founder''s actor only: clears an open closed cluster flag with a reason (recorded on the flag). Awards it held are not released by this: the founder decides each (app_founder_loyalty_resolve_hold). 20270130000000.';

-- The issuance controls for one engagement, counted in qualified ENGAGEMENTS of the day (the configuration's time zone),
-- this one included, never in CP (so multipliers never trip them): an emergency ceiling refuses the award (a viewer,
-- one viewer to one creator, the platform above ceiling_platform_multiple times its trailing baseline_days daily average
-- and at least ceiling_platform_floor); a review threshold only records a founder alert (a viewer, a pair, a creator
-- receiving above review_creator_multiple times its own trailing daily average and at least review_creator_floor).
-- Null values turn a control off. Counts are of revised awards made (issued or held). Evidence for the founder only.
create function sim.loyalty_cp_issuance(p_cs sim.loyalty_cp_settings, p_member uuid, p_creator uuid, p_at timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_day date := (p_at at time zone p_cs.time_zone)::date;
  v_from timestamptz := (v_day::timestamp) at time zone p_cs.time_zone;
  v_to timestamptz := ((v_day + 1)::timestamp) at time zone p_cs.time_zone;
  v_base_from timestamptz := ((v_day - p_cs.baseline_days)::timestamp) at time zone p_cs.time_zone;
  v_viewer integer;
  v_pair integer;
  v_creator integer;
  v_platform integer;
  v_platform_limit numeric;
  v_creator_limit numeric;
  v_ceiling text;
  v_alerts jsonb := '[]'::jsonb;
begin
  select count(*) + 1, count(*) filter (where x.creator_id = p_creator) + 1 into v_viewer, v_pair
  from sim.loyalty_cp_awards x where x.viewer_id = p_member and x.qualified_at >= v_from and x.qualified_at < v_to;
  if p_cs.ceiling_platform_multiple is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.loyalty:cp_platform', 0));
    select count(*) + 1 into v_platform from sim.loyalty_cp_awards x where x.qualified_at >= v_from and x.qualified_at < v_to;
    select greatest(p_cs.ceiling_platform_floor, p_cs.ceiling_platform_multiple * count(*) / p_cs.baseline_days) into v_platform_limit
    from sim.loyalty_cp_awards x where x.qualified_at >= v_base_from and x.qualified_at < v_from;
  end if;
  if p_cs.ceiling_viewer_daily is not null and v_viewer > p_cs.ceiling_viewer_daily then
    v_ceiling := 'viewer_daily';
  elsif p_cs.ceiling_pair_daily is not null and v_pair > p_cs.ceiling_pair_daily then
    v_ceiling := 'pair_daily';
  elsif v_platform_limit is not null and v_platform > v_platform_limit then
    v_ceiling := 'platform_daily';
  end if;
  if v_ceiling is null then
    if p_cs.review_viewer_daily is not null and v_viewer > p_cs.review_viewer_daily then
      v_alerts := v_alerts || pg_catalog.jsonb_build_object('kind', 'viewer_daily', 'engagements', v_viewer, 'threshold', p_cs.review_viewer_daily);
    end if;
    if p_cs.review_pair_daily is not null and v_pair > p_cs.review_pair_daily then
      v_alerts := v_alerts || pg_catalog.jsonb_build_object('kind', 'pair_daily', 'engagements', v_pair, 'threshold', p_cs.review_pair_daily);
    end if;
    if p_cs.review_creator_multiple is not null and p_creator is not null then
      select count(*) + 1 into v_creator from sim.loyalty_cp_awards x
      where x.creator_id = p_creator and x.qualified_at >= v_from and x.qualified_at < v_to;
      select greatest(p_cs.review_creator_floor, p_cs.review_creator_multiple * count(*) / p_cs.baseline_days) into v_creator_limit
      from sim.loyalty_cp_awards x where x.creator_id = p_creator and x.qualified_at >= v_base_from and x.qualified_at < v_from;
      if v_creator > v_creator_limit then
        v_alerts := v_alerts || pg_catalog.jsonb_build_object('kind', 'creator_received', 'engagements', v_creator, 'threshold', pg_catalog.round(v_creator_limit, 2));
      end if;
    end if;
  end if;
  return pg_catalog.jsonb_build_object('day', v_day, 'viewer', v_viewer, 'pair', v_pair, 'creator', v_creator, 'platform', v_platform,
                                       'platform_limit', pg_catalog.round(v_platform_limit, 2), 'ceiling', v_ceiling, 'alerts', v_alerts,
                                       'settings_version', p_cs.version);
end;
$$;
revoke all on function sim.loyalty_cp_issuance(sim.loyalty_cp_settings, uuid, uuid, timestamptz) from public, anon, authenticated, service_role;

-- Writes the creator side of one revised award (in the award's own state: recognized, or pending_review with it) and
-- its record.
create function sim.loyalty_cp_record(p_award sim.loyalty_awards, p_cs sim.loyalty_cp_settings, p_rel jsonb, p_split jsonb,
                                      p_ring jsonb, p_issuance jsonb, p_viewer bigint, p_side bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text := case when p_award.outcome = 'pending_review' then 'pending_review' else 'recognized' end;
  v_attr text := p_split ->> 'attribution';
  v_creator bigint := (p_split ->> 'creator_milli')::bigint;
  v_original_milli bigint := (p_split ->> 'original_milli')::bigint;
  v_original uuid := (p_split ->> 'original_creator')::uuid;
  v_component text := case when v_attr = 'post' then 'creator' else 'reaction_author_share' end;
  v_original_live uuid;
  v_rows smallint := 0;
begin
  if p_award.outcome = 'not_awarded' then
    return;
  end if;
  select u.id into v_original_live from auth.users u where u.id = v_original;
  -- How many issuance rows the award has (the sample guard writes none for a Splitpost-managed sample account).
  if exists (select 1 from sim.loyalty_ledger l where l.award_id = p_award.id and l.component = 'supporter' and l.reverses is null) then
    v_rows := 1;
  end if;
  if v_creator > 0 and p_award.creator_id is not null then
    insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id)
    values (p_award.creator_id, p_award.id, v_component, v_status, sim.loyalty_cp_points(v_creator), p_award.config_version,
            'loyalty:' || p_award.id || ':' || v_component, p_award.creator_id, p_award.canonical_post_id);
    if found then
      v_rows := v_rows + 1;
    end if;
  end if;
  if v_original_milli > 0 and v_original_live is not null then
    insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id)
    values (v_original_live, p_award.id, 'reaction_original_share', v_status, sim.loyalty_cp_points(v_original_milli), p_award.config_version,
            'loyalty:' || p_award.id || ':reaction_original_share', p_award.creator_id, p_award.canonical_post_id);
    if found then
      v_rows := v_rows + 1;
    end if;
  end if;
  -- Review alerts (no hold): the first of each kind for the account (and creator) on the day.
  insert into sim.loyalty_cp_alerts (kind, day, account_id, creator_id, award_id, engagements, threshold, settings_version)
  select x ->> 'kind', (p_issuance ->> 'day')::date, case when x ->> 'kind' = 'creator_received' then p_award.creator_id else p_award.member_id end,
         case when x ->> 'kind' = 'pair_daily' then p_award.creator_id end, p_award.id, (x ->> 'engagements')::integer, (x ->> 'threshold')::numeric,
         p_cs.version
  from pg_catalog.jsonb_array_elements(coalesce(p_issuance -> 'alerts', '[]'::jsonb)) x
  where x ->> 'kind' <> 'creator_received' or p_award.creator_id is not null
  on conflict do nothing;
  insert into sim.loyalty_cp_awards (award_id, viewer_id, post_id, creator_id, qualified_at, relationship_start, period_index, credited_months,
                                     active_months, tier, tier_name, multiplier, base_points, viewer_milli, creator_side_milli, attribution,
                                     original_creator_id, original_post_id, creator_milli, original_milli, withheld_milli, withheld_reason,
                                     viewer_class, creator_class, original_class, settings_version, ring, issuance, rows_written)
  values (p_award.id, p_award.member_id, p_award.post_id, p_award.creator_id, p_award.qualified_at, (p_rel ->> 'start')::timestamptz,
          (p_rel ->> 'period_index')::integer, (p_rel ->> 'credited_months')::integer, (p_rel ->> 'active_months')::integer,
          (p_rel ->> 'tier')::smallint, p_rel ->> 'name', (p_rel ->> 'multiplier')::numeric, p_cs.base_points, p_viewer, p_side, v_attr,
          v_original_live, (p_split ->> 'original_post')::uuid, v_creator, v_original_milli, (p_split ->> 'withheld_milli')::bigint,
          p_split ->> 'withheld_reason', analytics.class_for(p_award.member_id), analytics.class_for(p_award.creator_id),
          case when v_original is not null then analytics.class_for(v_original) end, p_cs.version, p_ring, p_issuance, v_rows);
end;
$$;
revoke all on function sim.loyalty_cp_record(sim.loyalty_awards, sim.loyalty_cp_settings, jsonb, jsonb, jsonb, jsonb, bigint, bigint) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_record(sim.loyalty_awards, sim.loyalty_cp_settings, jsonb, jsonb, jsonb, jsonb, bigint, bigint) is 'SP-PRODUCT-005I revised (20270130000000): writes the creator side of one revised award once (source keys): creator (an ordinary post) or reaction_author_share (a reaction) to the post''s creator, reaction_original_share to an active original''s creator, in the award''s own state (held with it), and records the decision in sim.loyalty_cp_awards. The sample guard still writes no entry for a Splitpost-managed sample account.';

-- ---------------------------------------------------------------------------
-- 5. The award path (20270129300000's, with every safeguard) with the revised engine's branches; the hold expiry that
--    leaves closed cluster holds to the founder; the reconciliation and Points activity with the revised
--    sources. Off: each answers exactly as before.

create or replace function sim.loyalty_award(p_member uuid, p_post uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paused boolean;
  v_cfg sim.loyalty_configs;
  v_em sim.loyalty_emergency%rowtype;
  v_q sim.reading_qualifications%rowtype;
  v_post social.posts%rowtype;
  v_prev sim.loyalty_awards%rowtype;
  v_award sim.loyalty_awards%rowtype;
  v_canon uuid;
  v_creator uuid;
  v_slot jsonb := '{}'::jsonb;
  v_prog jsonb := null;
  v_basis jsonb := null;
  v_reason text;
  v_outcome text;
  v_status text := null;
  v_mult numeric := 1;
  v_base numeric := 0;
  v_bonus integer := 0;
  v_full integer := 0;
  v_bonus_slot boolean := false;
  v_bonus_state text := 'none';
  v_holds text[] := '{}';
  v_used integer;
  v_sum bigint;
  v_rate numeric;
  v_near jsonb;
  v_day timestamptz;
  v_bs timestamptz;
  v_be timestamptz;
  v_cs timestamptz;
  v_ce timestamptz;
  v_window interval;
  v_detail jsonb;
  v_integrity jsonb;
  v_class text;
  -- SP-PRODUCT-005I (20270129300000): the live_points extension, read once per award.
  v_live boolean := false;
  v_ls sim.loyalty_live_settings;
  v_level jsonb;
  v_ring jsonb;
  v_attr jsonb;
  -- SP-PRODUCT-005I revised (20270130000000): the revised engine, read once per award.
  v_cps sim.loyalty_cp_settings;
  v_revised boolean := false;
  v_rel jsonb;
  v_viewer_milli bigint := 0;
  v_side_milli bigint := 0;
  v_split jsonb;
  v_issuance jsonb;
  v_cluster jsonb;
  v_extra text[];
begin
  if p_member is null or p_post is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  -- Refusals record nothing: the switch is off, or every reward is paused.
  if not ops.feature_on('clique_loyalty') then
    return sim.loyalty_refusal(p_post, 'not_available');
  end if;
  select coalesce(r.paused, false) into v_paused from sim.reward_settings r where r.id;
  if coalesce(v_paused, false) then
    return sim.loyalty_refusal(p_post, 'rewards_paused');
  end if;
  if ops.policies_outstanding(p_member) then
    return sim.loyalty_refusal(p_post, 'policies_outstanding');
  end if;
  -- Only a server-confirmed qualified view (stream C) earns: never a like, comment, save, repost or open.
  select * into v_q from sim.reading_qualifications q where q.member_id = p_member and q.post_id = p_post;
  if not found then
    return sim.loyalty_refusal(p_post, 'not_qualified');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.loyalty:' || p_member::text, 0));
  -- The member's review holds past their due date are resolved first (20270113000000).
  perform sim.loyalty_expire_holds(p_member);
  v_canon := sim.loyalty_canonical_post(p_post);
  select * into v_prev from sim.loyalty_awards a where a.member_id = p_member and a.canonical_post_id = v_canon;
  if found then
    if v_prev.post_id = p_post then
      return sim.loyalty_award_answer(v_prev, true);
    end if;
    -- The same content again (an exact duplicate): one award per canonical post.
    return sim.loyalty_refusal(p_post, 'already_counted') || pg_catalog.jsonb_build_object('canonical_post', v_canon);
  end if;

  v_cfg := sim.loyalty_config_current();
  -- SP-PRODUCT-005I: with live_points on, relationship progression replaces Boost and Boost Plus and the creator side
  -- earns; with it off, everything below is exactly as before.
  v_live := ops.feature_on('live_points');
  if v_live then
    v_ls := sim.loyalty_live_settings_current();
    -- 20270130000000: the revised engine unless the founder selected the superseded weekly one.
    v_cps := sim.loyalty_cp_settings_current();
    v_revised := v_cps.engine = 'revised';
  end if;
  -- The emergency controls as they apply now: a control past its review date has lapsed (20270113000000).
  v_em := sim.loyalty_emergency_effective();
  v_creator := v_q.author_id;
  v_window := pg_catalog.make_interval(hours => v_cfg.new_content_window_hours);
  select * into v_post from social.posts s where s.id = p_post;

  -- Never one's own post (stream C never qualifies one either): refused, nothing recorded.
  if v_creator = p_member then
    return sim.loyalty_refusal(p_post, 'own_post');
  end if;
  -- Eligibility (a reason here is permanent: the award is recorded as not awarded).
  if social.is_official(v_creator)
        or exists (select 1 from social.blocks b where (b.blocker_id = p_member and b.blocked_id = v_creator)
                                                  or (b.blocker_id = v_creator and b.blocked_id = p_member)) then
    v_reason := 'creator_unavailable';
  else
    v_slot := sim.loyalty_slot(v_cfg, p_member, v_creator, v_q.qualified_at);
    if not (v_slot ->> 'in_clique')::boolean then
      v_reason := 'not_in_clique';
    elsif not (v_slot ->> 'earning')::boolean then
      v_reason := v_slot ->> 'reason';
    elsif v_post.created_at < v_q.qualified_at - v_window then
      v_reason := 'not_new_content';
    elsif v_cfg.require_post_after_clique_join and v_post.created_at < (v_slot ->> 'added_at')::timestamptz then
      v_reason := 'posted_before_clique';
    end if;
  end if;

  -- The optional base cap (off unless the configuration enables it).
  if v_reason is null and v_cfg.base_cap_enabled then
    v_cs := sim.loyalty_period_start(v_cfg.period_anchor, v_cfg.base_cap_period_days, v_q.qualified_at);
    v_ce := v_cs + pg_catalog.make_interval(days => v_cfg.base_cap_period_days);
    if (v_cfg.base_cap_posts_per_creator is not null
        and (select count(*) from sim.loyalty_awards a where a.member_id = p_member and a.creator_id = v_creator and a.outcome <> 'not_awarded'
             and a.base_points > 0 and a.qualified_at >= v_cs and a.qualified_at < v_ce) >= v_cfg.base_cap_posts_per_creator)
       or (v_cfg.base_cap_posts_per_member is not null
        and (select count(*) from sim.loyalty_awards a where a.member_id = p_member and a.outcome <> 'not_awarded'
             and a.base_points > 0 and a.qualified_at >= v_cs and a.qualified_at < v_ce) >= v_cfg.base_cap_posts_per_member) then
      v_reason := 'base_limit_reached';
    end if;
  end if;

  if v_reason is null then
    if v_live and v_revised then
    -- 20270130000000: base points times the relationship multiplier (active months), in exact thousandths, for the
    -- viewer and the same for the creator side; no bonus, no weekly level, nothing stacks.
    v_rel := sim.loyalty_cp_relationship(v_cps, p_member, v_creator, v_q.qualified_at);
    v_viewer_milli := v_cps.base_points::bigint * (v_rel ->> 'multiplier_milli')::bigint;
    v_side_milli := v_viewer_milli;
    v_base := sim.loyalty_cp_points(v_viewer_milli);
    v_bonus_state := 'none';
    elsif v_live then
    -- SP-PRODUCT-005I: the relationship level's points per qualified view (4, 6, 8, 10, 15 by default); no bonus.
    v_level := sim.loyalty_live_level(v_ls, v_cfg, p_member, v_creator, v_q.qualified_at);
    v_base := (v_level ->> 'points')::integer;
    v_bonus_state := 'none';
    else
    v_base := v_cfg.base_points;
    -- Progress from qualified readings strictly before this one (20270113000000): this reading never
    -- establishes the consistency its own bonus pays for.
    v_basis := sim.loyalty_progress_at(v_cfg, p_member, v_creator, v_q.qualified_at, false);
    v_status := v_basis ->> 'status';
    v_mult := (v_basis ->> 'multiplier')::numeric;
    -- What the member sees after this reading: the same rules, this reading included.
    v_prog := sim.loyalty_progress_at(v_cfg, p_member, v_creator, v_q.qualified_at, true);

    -- Bonus earning: only with an unlocked benefit, under the configured mechanism.
    v_bs := sim.loyalty_period_start(v_cfg.period_anchor, v_cfg.bonus_period_days, v_q.qualified_at);
    v_be := v_bs + pg_catalog.make_interval(days => v_cfg.bonus_period_days);
    if v_cfg.bonus_mechanism = 'none' then
      v_bonus_state := 'none';
    elsif v_status = 'building' then
      v_bonus_state := 'not_unlocked';
    else
      v_used := sim.loyalty_bonus_used(p_member, v_creator, v_bs, v_be);
      v_full := pg_catalog.round(v_base * (v_mult - 1))::integer;
      if v_cfg.bonus_mechanism = 'boosted_allocation' then
        if v_used < v_cfg.boost_allocation_posts then
          v_bonus := v_full;
          v_bonus_slot := true;
        end if;
      elsif v_cfg.bonus_mechanism = 'diminishing_rate' then
        v_rate := v_cfg.diminishing_rates[v_used + 1];
        if v_rate is not null then
          v_bonus := pg_catalog.round(v_full * v_rate)::integer;
          v_bonus_slot := true;
        end if;
      elsif v_cfg.bonus_mechanism = 'periodic_consistency' then
        if v_used = 0 then
          v_bonus := case v_status when 'boosted' then v_cfg.periodic_bonus_boosted else v_cfg.periodic_bonus_intro end;
          v_bonus_slot := true;
        end if;
      end if;
      -- The optional bonus budget per member and bonus period (every creator together).
      if v_bonus > 0 and v_cfg.member_bonus_budget is not null then
        select coalesce(sum(a.bonus_points), 0) into v_sum from sim.loyalty_awards a
        where a.member_id = p_member and a.outcome <> 'not_awarded' and a.qualified_at >= v_bs and a.qualified_at < v_be;
        v_bonus := least(v_bonus, greatest(0, v_cfg.member_bonus_budget - v_sum)::integer);
      end if;
      v_bonus_state := case when v_bonus > 0 then 'applied' else 'used_up' end;
      if v_bonus = 0 then
        v_bonus_slot := false;
      end if;
    end if;
    end if;

    -- Ordinary limits: optional, off by default. Past a limit the bonus goes first; base only if base itself does not fit.
    if v_cfg.ordinary_limits_enabled then
      v_day := (pg_catalog.date_trunc('day', v_q.qualified_at at time zone v_cfg.time_zone)) at time zone v_cfg.time_zone;
      if v_cfg.ordinary_member_daily_points is not null then
        select coalesce(sum(a.base_points + a.bonus_points), 0) into v_sum from sim.loyalty_awards a
        where a.member_id = p_member and a.outcome <> 'not_awarded' and a.qualified_at >= v_day and a.qualified_at < v_day + interval '1 day';
        if v_sum + v_base > v_cfg.ordinary_member_daily_points then
          v_reason := 'ordinary_limit';
        elsif v_sum + v_base + v_bonus > v_cfg.ordinary_member_daily_points then
          v_bonus := (v_cfg.ordinary_member_daily_points - v_sum - v_base)::integer;
          v_bonus_state := case when v_bonus > 0 then 'applied' else 'limit' end;
        end if;
      end if;
      if v_reason is null and v_cfg.ordinary_creator_daily_points is not null then
        select coalesce(sum(a.base_points + a.bonus_points), 0) into v_sum from sim.loyalty_awards a
        where a.member_id = p_member and a.creator_id = v_creator and a.outcome <> 'not_awarded'
          and a.qualified_at >= v_day and a.qualified_at < v_day + interval '1 day';
        if v_sum + v_base > v_cfg.ordinary_creator_daily_points then
          v_reason := 'ordinary_limit';
        elsif v_sum + v_base + v_bonus > v_cfg.ordinary_creator_daily_points then
          v_bonus := (v_cfg.ordinary_creator_daily_points - v_sum - v_base)::integer;
          v_bonus_state := case when v_bonus > 0 then 'applied' else 'limit' end;
        end if;
      end if;
      if v_bonus = 0 then
        v_bonus_slot := false;
      end if;
    end if;
  end if;

  -- Emergency controls: economic or operational earning pauses, not integrity holds. Under a pause the award is
  -- recorded as not earned (accurately reported as earning paused): nothing is pending and nothing is owed later.
  if v_reason is null then
    if v_em.bonus_paused and v_bonus > 0 then
      v_bonus := 0;
      v_bonus_slot := false;
      v_bonus_state := 'paused';
    end if;
    if v_em.earning_paused then
      v_reason := 'earning_paused';
    elsif v_em.aggregate_daily_points is not null or v_em.creator_daily_points is not null then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.loyalty:emergency', 0));
      v_day := (pg_catalog.date_trunc('day', v_q.qualified_at at time zone v_cfg.time_zone)) at time zone v_cfg.time_zone;
      if (v_em.aggregate_daily_points is not null
          and (select coalesce(sum(a.base_points + a.bonus_points), 0) from sim.loyalty_awards a
               where a.outcome <> 'not_awarded' and a.qualified_at >= v_day and a.qualified_at < v_day + interval '1 day')
              + v_base + v_bonus > v_em.aggregate_daily_points)
         or (v_em.creator_daily_points is not null
          and (select coalesce(sum(a.base_points + a.bonus_points), 0) from sim.loyalty_awards a
               where a.creator_id = v_creator and a.outcome <> 'not_awarded' and a.qualified_at >= v_day and a.qualified_at < v_day + interval '1 day')
              + v_base + v_bonus > v_em.creator_daily_points) then
        v_reason := 'emergency_limit';
      end if;
    end if;
    if v_base + v_bonus = 0 and v_reason is null then
      -- A configuration with zero base points and no bonus: recorded, nothing to issue.
      v_reason := 'base_limit_reached';
    end if;
  end if;

  -- Integrity (proportionate, corroborated, explainable). The near-duplicate hook records a review signal first.
  if v_reason is null then
    v_near := sim.loyalty_near_duplicate_signal(p_post, v_canon);
    if v_near is not null then
      perform sim.loyalty_raise_signal('near_duplicate', null, v_creator, p_post, v_near, 'near_duplicate_hook');
    end if;
  end if;
  v_integrity := sim.loyalty_integrity(v_cfg, p_member, v_creator, p_post, v_canon, v_q.qualified_at);
  v_class := v_integrity ->> 'class';
  if v_reason is null and v_class = 'confirmed_duplicate_or_fraud' then
    v_reason := 'integrity_confirmed';
  elsif v_reason is null and v_class = 'suspicious' then
    v_holds := array(select pg_catalog.jsonb_array_elements_text(v_integrity -> 'hold_kinds'));
  end if;
  -- SP-PRODUCT-005I: a view ring (reciprocal or clustered viewing among a small set of accounts) holds the award for
  -- the founder's review, on top of every check above (never instead of one).
  if v_live and v_revised and v_reason is null then
    -- 20270130000000: the issuance controls in qualified engagements (an emergency ceiling refuses; a review threshold
    -- only alerts the founder, recorded with the award), then the view ring (the rule of 20270129300000, unchanged) and
    -- the closed cluster rule (the viewer or the creator flagged), on top of every check above. A hold covers the viewer
    -- and the creator side together and is never released by its due date.
    v_issuance := sim.loyalty_cp_issuance(v_cps, p_member, v_creator, v_q.qualified_at);
    if v_issuance ->> 'ceiling' is not null then
      v_reason := 'emergency_limit';
      v_integrity := v_integrity || pg_catalog.jsonb_build_object('issuance', v_issuance);
    else
      v_ring := sim.loyalty_live_ring(v_ls, p_member, v_creator, v_q.qualified_at);
      v_cluster := sim.loyalty_cp_cluster_check(v_cps, p_member, v_creator, v_q.qualified_at);
      v_extra := case when v_ring is not null then array['view_ring'] else '{}'::text[] end
                 || case when v_cluster is not null then array['closed_cluster'] else '{}'::text[] end;
      if pg_catalog.cardinality(v_extra) > 0 then
        v_holds := v_holds || v_extra;
        v_integrity := v_integrity || pg_catalog.jsonb_build_object(
          'class', 'suspicious', 'rule', case when v_class = 'suspicious' then v_integrity ->> 'rule' else v_extra[1] end,
          'ring', v_ring, 'cluster', v_cluster, 'hold_kinds', coalesce(v_integrity -> 'hold_kinds', '[]'::jsonb) || pg_catalog.to_jsonb(v_extra));
        v_class := 'suspicious';
      end if;
    end if;
  elsif v_live and v_reason is null then
    v_ring := sim.loyalty_live_ring(v_ls, p_member, v_creator, v_q.qualified_at);
    if v_ring is not null then
      v_class := 'suspicious';
      v_holds := v_holds || 'view_ring'::text;
      v_integrity := v_integrity || pg_catalog.jsonb_build_object(
        'class', 'suspicious', 'rule', case when v_integrity ->> 'class' = 'suspicious' then v_integrity ->> 'rule' else 'view_ring' end,
        'ring', v_ring, 'hold_kinds', coalesce(v_integrity -> 'hold_kinds', '[]'::jsonb) || '["view_ring"]'::jsonb);
    end if;
  end if;

  if v_reason is not null then
    v_outcome := 'not_awarded';
    v_base := 0;
    v_bonus := 0;
    v_bonus_slot := false;
  elsif pg_catalog.cardinality(v_holds) > 0 then
    v_outcome := 'pending_review';
  else
    v_outcome := 'issued';
  end if;

  v_detail := pg_catalog.jsonb_build_object(
    'creator', v_creator,
    'boost', case when v_prog is null then null else pg_catalog.jsonb_build_object(
               'status', v_status, 'multiplier', v_mult, 'bonus_mechanism', v_cfg.bonus_mechanism, 'bonus_state', v_bonus_state,
               'bonus_remaining', sim.loyalty_bonus_remaining(v_cfg, p_member, v_creator, v_q.qualified_at)
                                  - case when v_bonus_slot then 1 else 0 end,
               -- What the bonus rests on: credited periods established by earlier qualified readings only.
               'basis', pg_catalog.jsonb_build_object('credits', v_basis -> 'credits', 'readings_before', v_q.qualified_at)) end,
    'progress', v_prog,
    'next_slot_at', v_slot -> 'next_slot_at');
  if v_live and v_revised and v_outcome <> 'not_awarded' then
    -- 20270130000000: the original's state now decides the creator side's split (future awards only).
    v_attr := sim.loyalty_live_attribution(v_ls, p_member, v_creator, p_post, 0);
    v_split := sim.loyalty_cp_split(v_attr, v_side_milli);
    v_detail := v_detail || pg_catalog.jsonb_build_object('connection_points', pg_catalog.jsonb_build_object(
      'relationship', v_rel ->> 'name', 'tier', v_rel -> 'tier', 'active_months', v_rel -> 'active_months', 'multiplier', v_rel -> 'multiplier',
      'points', v_base, 'creator_side', sim.loyalty_cp_points(v_side_milli), 'attribution', v_split -> 'attribution',
      'settings_version', v_cps.version));
  elsif v_live and v_outcome <> 'not_awarded' then
    v_attr := sim.loyalty_live_attribution(v_ls, p_member, v_creator, p_post, v_base::integer);
    v_detail := v_detail || pg_catalog.jsonb_build_object('live_points', pg_catalog.jsonb_build_object(
      'level', v_level -> 'level', 'level_name', v_level -> 'name', 'points', v_base, 'active_weeks', v_level -> 'active_weeks',
      'creator_side', v_attr -> 'creator_side', 'attribution', v_attr -> 'attribution', 'settings_version', v_ls.version));
  end if;

  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason,
                                  base_points, bonus_points, bonus_slot, boost_status, config_version, hold_reasons,
                                  integrity_class, integrity, review_due_at, detail)
  values (p_member, v_canon, p_post, v_creator, v_q.qualified_at, v_outcome,
          case when v_outcome = 'pending_review' then 'pending_review' else v_reason end,
          v_base, v_bonus, v_bonus_slot, v_status, v_cfg.version, v_holds,
          v_class, v_integrity,
          case when v_outcome = 'pending_review' then pg_catalog.now() + pg_catalog.make_interval(days => v_cfg.review_hold_days) end,
          v_detail)
  returning * into v_award;

  if v_outcome <> 'not_awarded' then
    if v_base > 0 then
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id)
      values (p_member, v_award.id, case when v_live and v_revised then 'supporter' else 'base' end,
              case when v_outcome = 'pending_review' then 'pending_review' else 'recognized' end,
              v_base, v_cfg.version, 'loyalty:' || v_award.id || case when v_live and v_revised then ':supporter' else ':base' end,
              v_creator, v_canon);
    end if;
    if v_bonus > 0 then
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id)
      values (p_member, v_award.id, 'bonus', case when v_outcome = 'pending_review' then 'pending_review' else 'recognized' end,
              v_bonus, v_cfg.version, 'loyalty:' || v_award.id || ':bonus', v_creator, v_canon);
    end if;
  end if;
  if v_live and v_revised and v_outcome <> 'not_awarded' then
    perform sim.loyalty_cp_record(v_award, v_cps, v_rel, v_split,
                                 pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('view_ring', v_ring, 'closed_cluster', v_cluster)),
                                 v_issuance, v_viewer_milli, v_side_milli);
  elsif v_live and v_outcome <> 'not_awarded' then
    perform sim.loyalty_live_record(v_award, v_ls, v_level, v_attr, v_ring);
  end if;
  return sim.loyalty_award_answer(v_award, false);
end;
$$;
comment on function sim.loyalty_award(uuid, uuid) is 'SP-MVP-EXT-001 C2: awards loyalty points for one server-confirmed qualified view (stream C) once per member and canonical post, under the configuration in force. Refuses (records nothing) while clique_loyalty is off, rewards are paused or terms are outstanding. Never reads intel, taxonomy or focus. Since 20270113000000: the weekly bonus rests only on consistency established by earlier qualified readings, the emergency controls apply until their review date, and the member''s overdue review holds are resolved first. SP-PRODUCT-005I (20270129300000): with live_points on, the relationship level''s points (sim.loyalty_live_level) replace base and bonus, a view ring holds the award for the founder''s review, and the creator side is recorded with the award. 20270130000000: with live_points on and the revised engine selected (the default), base_points times the relationship multiplier by active months (sim.loyalty_cp_relationship) for the viewer (component supporter) and the same creator side (creator, or reaction_author_share and reaction_original_share 50/50 on a reaction, sim.loyalty_cp_split), exact in thousandths; emergency ceilings in qualified engagements refuse and review thresholds alert (sim.loyalty_cp_issuance), the view ring and the closed cluster rule hold (sim.loyalty_live_ring, sim.loyalty_cp_cluster_check); recorded in sim.loyalty_cp_awards (sim.loyalty_cp_record). Off: exactly as before.';
create or replace function sim.loyalty_expire_holds(p_member uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  e record;
  v_confirmed boolean;
  n integer := 0;
begin
  for r in select a.* from sim.loyalty_awards a
           where a.outcome = 'pending_review' and a.review_due_at <= pg_catalog.now() and (p_member is null or a.member_id = p_member)
             -- SP-PRODUCT-005I (20270129300000): a view ring hold waits for the founder's own decision.
             and not ('view_ring' = any (a.hold_reasons))
             -- 20270130000000: nor does a closed cluster hold.
             and not ('closed_cluster' = any (a.hold_reasons))
           order by a.id loop
    if sim.loyalty_award_state(r.id) <> 'pending_review' then
      continue;
    end if;
    v_confirmed := exists (select 1 from sim.loyalty_review_signals s join sim.loyalty_signal_resolutions x on x.signal_id = s.id
                           where x.outcome = 'confirmed'
                             and (s.member_id = r.member_id or s.creator_id = r.creator_id or s.post_id in (r.post_id, r.canonical_post_id)));
    for e in select l.* from sim.loyalty_ledger l where l.award_id = r.id and l.reverses is null order by l.id loop
      if sim.loyalty_entry_state(e.id) <> 'pending_review' then
        continue;
      end if;
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, reverses, reason, actor)
      values (e.member_id, e.award_id, e.component, case when v_confirmed then 'rejected' else 'approved' end,
              case when v_confirmed then -e.points else 0 end, e.config_version, 'loyalty:review:' || e.id, e.creator_id, e.post_id, e.id,
              case when v_confirmed then 'The review period ended with a confirmed finding: these points are not confirmed.'
                   else 'The review period ended without a finding: these points are confirmed.' end, 'engine')
      on conflict (source_key) do nothing;
      if found then
        n := n + 1;
      end if;
    end loop;
  end loop;
  return n;
end;
$$;
comment on function sim.loyalty_expire_holds(uuid) is 'Server step (a member''s awards, or every member''s with null): a review hold past its due date that nobody decided is released when no finding was confirmed and declined when one was, as ledger rows with the engine as actor (the same source key as a founder decision, so it happens once). Runs on each award for the member and from the scheduled step. Since 20270129300000 a view ring hold, and since 20270130000000 a closed cluster hold (closed_cluster), is never released or declined by its due date: only the founder decides it (app_founder_loyalty_resolve_hold).';

create or replace function sim.loyalty_reconcile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_fail jsonb := '[]'::jsonb;
  v_members integer := 0;
  v_shown numeric := 0;
  v_legacy numeric := 0;
  v_loyalty numeric := 0;
  r record;
  b jsonb;
  v_l numeric;
  v_y numeric;
  v_act numeric;
begin
  for r in select m from (select l.member_id as m from sim.points_ledger l where l.member_id is not null
                          union select x.member_id from sim.loyalty_ledger x) u order by m loop
    v_members := v_members + 1;
    b := sim.loyalty_points_balance(r.m);
    -- Signed sum: a settled entry and its settlement row cancel, as do a reversal or a declined review and its entry.
    select coalesce(sum(l.points), 0) - coalesce(sum(l.points) filter (where l.reverses is null and sim.award_state(l.id) = 'pending_review'), 0)
    into v_l from sim.points_ledger l where l.member_id = r.m;
    select coalesce(sum(x.points), 0) - coalesce(sum(x.points) filter (where x.reverses is null and sim.loyalty_entry_state(x.id) = 'pending_review'), 0)
    into v_y from sim.loyalty_ledger x where x.member_id = r.m;
    select coalesce(sum((a ->> 'points')::numeric) filter (where (a ->> 'counts_in_balance')::boolean), 0)
    into v_act from pg_catalog.jsonb_array_elements(sim.loyalty_points_activity(r.m, null, 100000)) a;
    v_shown := v_shown + (b ->> 'balance')::numeric;
    v_legacy := v_legacy + v_l;
    v_loyalty := v_loyalty + v_y;
    if (b ->> 'balance')::numeric <> v_l + v_y or v_act <> v_l + v_y
       or (b #>> '{sources,0,confirmed}')::numeric <> v_l or (b #>> '{sources,1,confirmed}')::numeric <> v_y
       or (b ->> 'redeemable')::boolean then
      v_fail := v_fail || pg_catalog.jsonb_build_object('check', 'balance', 'member', r.m, 'shown', b ->> 'balance',
                                                        'legacy', v_l, 'loyalty', v_y, 'activity', v_act);
    end if;
  end loop;
  -- SP-PRODUCT-005I (20270129300000): an award's issued points include its creator side (sim.loyalty_live_shares).
  for r in select a.id, a.base_points + a.bonus_points
                        + coalesce((select s.creator_points + s.original_points from sim.loyalty_live_shares s where s.award_id = a.id), 0)
                        -- 20270130000000: and the revised engine's creator side (thousandths).
                        + coalesce((select sim.loyalty_cp_points(c.creator_milli + c.original_milli) from sim.loyalty_cp_awards c where c.award_id = a.id), 0) as issued,
                  (select count(*) from sim.loyalty_ledger x where x.award_id = a.id and x.reverses is null) as issues,
                  (select count(distinct x.component) from sim.loyalty_ledger x where x.award_id = a.id and x.reverses is null) as components,
                  (select coalesce(sum(x.points), 0) from sim.loyalty_ledger x where x.award_id = a.id) as net
           from sim.loyalty_awards a
           where a.outcome <> 'not_awarded' or exists (select 1 from sim.loyalty_ledger x where x.award_id = a.id) loop
    if r.issues <> r.components or r.net < 0 or r.net > r.issued then
      v_fail := v_fail || pg_catalog.jsonb_build_object('check', 'award', 'award', r.id, 'issued', r.issued, 'net', r.net, 'issues', r.issues);
    end if;
  end loop;
  if exists (select 1 from sim.loyalty_ledger x join sim.points_ledger l on l.source_key = x.source_key) then
    v_fail := v_fail || pg_catalog.jsonb_build_object('check', 'source_keys', 'detail', 'a source key is in both ledgers');
  end if;
  if exists (select 1 from sim.loyalty_ledger x where x.financial_eligibility <> 'simulated_not_redeemable' or x.funding_class <> 'unfunded_simulated') then
    v_fail := v_fail || pg_catalog.jsonb_build_object('check', 'eligibility', 'detail', 'a loyalty entry is not simulated and not redeemable');
  end if;
  return pg_catalog.jsonb_build_object(
    'ok', pg_catalog.jsonb_array_length(v_fail) = 0, 'members', v_members,
    'displayed_total', pg_catalog.trim_scale(v_shown), 'legacy_total', pg_catalog.trim_scale(v_legacy), 'loyalty_total', pg_catalog.trim_scale(v_loyalty),
    'failures', v_fail, 'checked_at', pg_catalog.now(),
    'note', 'Every confirmed entry of each ledger is counted once; pending and settled legacy points are not in the balance; nothing is converted or repriced; simulated, never redeemable.');
end;
$$;
comment on function sim.loyalty_reconcile() is 'Owner only: checks that every member''s one balance equals both ledgers'' confirmed entries and Points activity, that no award paid more than it issued (its creator side included: 20270129300000 and 20270130000000), that no source key is in both ledgers and that every loyalty entry is simulated and not redeemable. Exact numbers since 20270130000000.';

create or replace function sim.loyalty_points_activity(p_member uuid, p_before timestamptz, p_limit integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with legacy as (
    select l.id, l.created_at, l.action, l.status, l.points, l.post_id, l.creator_id, l.rule_version, l.redeemable, l.reverses,
           case when l.reverses is null then sim.award_state(l.id) end as state,
           case when l.reverses is null then sim.award_state(l.id) else sim.award_state(l.reverses) end as original_state
    from sim.points_ledger l
    where l.member_id = p_member and (p_before is null or l.created_at < p_before)
    order by l.created_at desc, l.id desc limit p_limit
  ), loyal as (
    select l.*, case when l.reverses is null then sim.loyalty_entry_state(l.id) end as state,
           sim.loyalty_entry_state(coalesce(l.reverses, l.id)) as original_state
    from sim.loyalty_ledger l
    where l.member_id = p_member and (p_before is null or l.created_at < p_before)
    order by l.created_at desc, l.id desc limit p_limit
  ), e as (
    select l.created_at as at, 'gam2-v1' as src, l.id, pg_catalog.jsonb_build_object(
             'source', 'gam2-v1', 'id', l.id, 'at', l.created_at, 'component', l.action, 'kind', l.status, 'state', l.state,
             'points', l.points, 'post', l.post_id, 'creator', l.creator_id,
             'creator_username', (select v.username from social.visible_members v where v.id = l.creator_id),
             'rule_version', l.rule_version,
             'funding_class', case when l.redeemable then 'legacy_fan_pool_simulated' else 'legacy_recognition' end,
             'financial_eligibility', case when l.redeemable then 'legacy_simulated_pool_share' else 'not_redeemable' end,
             'counts_in_balance', l.status <> 'settled' and l.original_state <> 'settled'
                                  and not (l.reverses is null and l.original_state = 'pending_review'),
             'explanation_key', case
               when l.status = 'settled' then 'points_settled_simulated'
               when l.status = 'reversal' then 'points_reversed'
               when l.status = 'rejected' then 'points_not_confirmed'
               when l.status = 'approved' then 'points_confirmed'
               when l.state = 'pending_review' then 'points_pending_review'
               when l.state = 'rejected' then 'points_not_confirmed'
               when l.state = 'reversal' then 'points_reversed'
               else 'earlier_connection_points' end) as j
    from legacy l
    union all
    select l.created_at, 'clique_loyalty', l.id, pg_catalog.jsonb_build_object(
             'source', l.source, 'id', l.id, 'at', l.created_at, 'award', l.award_id, 'component', l.component, 'kind', l.status,
             'state', l.state, 'points', l.points, 'post', l.post_id, 'creator', l.creator_id,
             'creator_username', (select v.username from social.visible_members v where v.id = l.creator_id),
             'rule_version', l.config_version, 'funding_class', l.funding_class, 'financial_eligibility', l.financial_eligibility,
             'counts_in_balance', not (l.reverses is null and l.original_state = 'pending_review'),
             'explanation_key', case l.status when 'reversal' then 'points_reversed' when 'rejected' then 'points_not_confirmed'
                                              when 'approved' then 'points_confirmed'
                                              else case when l.reverses is not null then 'points_restored'
                                                        when l.state = 'pending_review' then 'points_pending_review'
                                                        when l.component = 'bonus' and c.bonus_mechanism = 'periodic_consistency'
                                                          then 'weekly_points_boost'
                                                        when l.component = 'bonus' then 'points_boost'
                                                        -- SP-PRODUCT-005I (20270129300000): the creator side.
                                                        when l.component = 'creator_share' then 'creator_share_points'
                                                        when l.component = 'reaction_share' then 'reaction_share_points'
                                                        -- 20270130000000: the revised engine's sources.
                                                        when l.component = 'supporter' then 'supporter_points'
                                                        when l.component = 'creator' then 'creator_points'
                                                        when l.component = 'reaction_author_share' then 'reaction_author_points'
                                                        when l.component = 'reaction_original_share' then 'reaction_original_points'
                                                        else 'base_points' end end,
             -- Integration 2 (EB2, 06 R11): the weekly consistency bonus is paid with the member's first eligible post of
             -- the week but is its own entry ("Points boost: you kept up with <creator> last week"); triggered_by names
             -- the post that triggered it, which keeps its own base entry.
             'triggered_by', case when l.component = 'bonus' and c.bonus_mechanism = 'periodic_consistency'
                                  then pg_catalog.jsonb_build_object('kind', 'first_eligible_post_of_week', 'post', l.post_id) end)
    from loyal l left join sim.loyalty_configs c on c.version = l.config_version
  )
  select coalesce(pg_catalog.jsonb_agg(x.j order by x.at desc, x.src, x.id desc), '[]'::jsonb)
  from (select * from e order by e.at desc, e.src, e.id desc limit p_limit) x;
$$;


-- ---------------------------------------------------------------------------
-- 5b. Leaderboard categories, explicit and fail closed. Every source key (the ledger's earning_source, the split
--     journey's source keys and the Champions counted categories) maps to exactly one category: supporter, creator,
--     other (Overall only) or excluded (no board: referral points, founder decision Dec 18, 2026). An unknown source maps to none and counts in no category and no total, never in a
--     supporter or Boost bucket. Champions' counted entries are exact and classified explicitly; the Champions totals
--     stay whole CP, rounded down at each member's total (never per entry).

create function sim.loyalty_cp_source_category(p_source text)
returns text
language sql
immutable
security definer
set search_path = ''
as $$
  select case p_source
    -- Supporter: the member's own qualified engagement with creators in their Clique.
    when 'view' then 'supporter' when 'clique' then 'supporter' when 'clique_views' then 'supporter'
    when 'progression' then 'supporter' when 'boost' then 'supporter' when 'supporter' then 'supporter'
    -- Creator: engagement received on the member's posts and reactions.
    when 'creator_share' then 'creator' when 'reaction_share' then 'creator' when 'creator_views' then 'creator'
    when 'reaction_attribution' then 'creator' when 'creator' then 'creator'
    when 'reaction_author_share' then 'creator' when 'reaction_original_share' then 'creator'
    -- Other (Overall only): recognition and earlier rules.
    when 'feedback_recognition' then 'other' when 'legacy' then 'other'
    -- Excluded (no board at all, Overall included; founder decision Dec 18, 2026): referral points. They stay in the
    -- member's own balance and history.
    when 'qualified_referral' then 'excluded' when 'own_audience_referral' then 'excluded' when 'referral' then 'excluded'
    else null end;
$$;
revoke all on function sim.loyalty_cp_source_category(text) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_source_category(text) is 'SP-PRODUCT-005I revised (20270130000000), owner only: the one leaderboard category of a source key (an earning_source, a split journey source key or a Champions counted category): supporter (view, clique, clique_views, progression, boost, supporter), creator (creator_share, reaction_share, creator_views, reaction_attribution, creator, reaction_author_share, reaction_original_share) other, counted in Overall only (feedback_recognition, legacy), or excluded, counted on no board at all, Overall included (qualified_referral, own_audience_referral, referral: founder decision Dec 18, 2026; they stay in the member''s own balance and history). Null for anything else: fail closed, an unknown source counts in no category and no total. Check 129 proves every earning_source the schema can produce maps to exactly one category. 20270130100000 (sim.champions_source_categories) holds the same map as data for the Champions boards.';

drop function sim.champions_counted_entries(timestamptz);
create or replace function sim.champions_counted_entries(p_since timestamptz)
returns table (member_id uuid, category text, points numeric, confirmed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.member_id, x.category, x.points, x.confirmed_at
  from (
    -- Loyalty points, confirmed: recognized at issue, or approved after review (or restored after a reversal). Pending,
    -- rejected and reversed entries never count. Each component is classified explicitly; a component not listed here
    -- counts nowhere (fail closed). 20270130000000: exact amounts (thousandths).
    select l.member_id,
           case l.component when 'base' then 'clique' when 'bonus' then 'boost'
                            when 'creator_share' then 'creator_share' when 'reaction_share' then 'reaction_share'
                            when 'supporter' then 'supporter' when 'creator' then 'creator'
                            when 'reaction_original_share' then 'reaction_original_share'
                            when 'reaction_author_share' then 'reaction_author_share' end as category,
           l.points, sim.loyalty_confirmed_at(l.id) as confirmed_at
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
                         when 'feedback_recognition' then 'feedback_recognition' end,
           l.points::numeric, sim.award_confirmed_at(l.id)
    from sim.points_ledger l
    where l.member_id is not null and l.reverses is null and l.points > 0
      and ((l.action in ('qualified_referral', 'own_audience_referral') and l.economy) or l.action = 'feedback_recognition')
      and coalesce((select y.status from sim.points_ledger y where y.reverses = l.id and y.status <> 'settled' order by y.id desc limit 1),
                   l.status) in ('recognized', 'approved')
      and not sim.award_held(l.id)
  ) x
  where x.confirmed_at >= p_since
    and sim.loyalty_cp_source_category(x.category) is not null
    -- Under review for unusual activity: an open loyalty review signal about the member holds all their points back
    -- until it is resolved.
    and not exists (select 1 from sim.loyalty_review_signals s
                    where s.member_id = x.member_id
                      and not exists (select 1 from sim.loyalty_signal_resolutions r where r.signal_id = s.id));
$$;
comment on function sim.champions_counted_entries(timestamptz) is 'Community Champions (20270126500000; 20270130000000: exact and explicitly classified): every counted entry confirmed since p_since (pack §3): confirmed loyalty points by component (clique, boost, creator_share, reaction_share, supporter, creator, reaction_original_share, reaction_author_share), approved current-rule referral points, issued feedback recognition points; with its confirmation time; none for a member with an open loyalty review signal. Each category has exactly one leaderboard category (sim.loyalty_cp_source_category); an unknown one counts nowhere. Referral entries are still returned here (the result is unchanged for every earlier source); 20270130100000 removes the excluded sources from every board by filtering this function''s rows. Reads the ledgers only; never writes, never changes redeemable or fan pool participation. Server use only.';
revoke all on function sim.champions_counted_entries(timestamptz) from public, anon, authenticated, service_role;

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
    select c.member_id, c.week_start, pg_catalog.floor(sum(c.points))::bigint as pts from pg_temp.champions_entries c group by 1, 2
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
  -- 20270130000000: entries are exact (thousandths); each member's period total is whole CP, rounded down at the total,
  -- never per entry, and a total below 1 CP gives no row. With whole-number entries (the revised engine off) this is
  -- exactly as before.
  delete from sim.champions_totals;
  insert into sim.champions_totals (period, period_start, member_id, points)
  select 'week', v_week, c.member_id, pg_catalog.floor(sum(c.points))::bigint from pg_temp.champions_entries c where c.week_start = v_week group by c.member_id having sum(c.points) >= 1
  union all
  select 'month', v_month, c.member_id, pg_catalog.floor(sum(c.points))::bigint from pg_temp.champions_entries c
  where sim.champions_month_of(c.confirmed_at) = v_month group by c.member_id having sum(c.points) >= 1
  union all
  select 'all', v_set.launched_on, c.member_id, pg_catalog.floor(sum(c.points))::bigint from pg_temp.champions_entries c group by c.member_id having sum(c.points) >= 1;
  get diagnostics v_rows = row_count;

  -- 20270129400000: the previous week's and month's points, for movement only, replaced each run (points only), and
  -- only while champions_periods is on; otherwise none are kept.
  delete from sim.champions_previous_totals;
  if ops.feature_on('champions_periods') then
    insert into sim.champions_previous_totals (period, period_start, member_id, points)
    select 'week', v_week - 7, c.member_id, pg_catalog.floor(sum(c.points))::bigint from pg_temp.champions_entries c where c.week_start = v_week - 7 group by c.member_id having sum(c.points) >= 1
    union all
    select 'month', (v_month - interval '1 month')::date, c.member_id, pg_catalog.floor(sum(c.points))::bigint from pg_temp.champions_entries c
    where sim.champions_month_of(c.confirmed_at) = (v_month - interval '1 month')::date group by c.member_id having sum(c.points) >= 1;
    get diagnostics v_previous = row_count;
  end if;
  return pg_catalog.jsonb_build_object('refreshed', true, 'week', v_week, 'month', v_month, 'launched_on', v_set.launched_on,
                                       'rows', v_rows, 'weeks_held', v_held, 'previous_rows', v_previous);
end;
$$;
comment on function sim.champions_refresh() is 'Community Champions (20270126500000; previous periods 20270129400000; exact entries, whole totals rounded down 20270130000000): recomputes this week''s, this month''s and the all-time totals (Toronto; from launch) from the counted entries, holding any week above the configured multiple of the member''s median week for founder review; while champions_periods is on also the previous week''s and month''s points (sim.champions_previous_totals, movement only). Numbers only: who is shown is decided live by public.app_champions and public.app_champions_period. Does nothing while community_champions is off. Owner only; scheduling (nightly) is an operator step.';
revoke all on function sim.champions_refresh() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. One balance, exact: the loyalty part and the balance in exact numbers (whole numbers print as before).

-- Replaces 20270110000000's function (dropped first because the result columns change type).
drop function sim.loyalty_points(uuid);
create or replace function sim.loyalty_points(p_member uuid, out available numeric, out pending numeric, out base numeric, out bonus numeric)
language sql
stable
set search_path = ''
as $$
  with l as (
    select x.points, x.component,
           x.reverses is null and x.status = 'pending_review' and sim.loyalty_entry_state(x.id) = 'pending_review' as is_pending
    from sim.loyalty_ledger x where x.member_id = p_member)
  select pg_catalog.trim_scale(coalesce(sum(points) filter (where not is_pending), 0)),
         pg_catalog.trim_scale(coalesce(sum(points) filter (where is_pending), 0)),
         pg_catalog.trim_scale(coalesce(sum(points) filter (where not is_pending and component = 'base'), 0)),
         pg_catalog.trim_scale(coalesce(sum(points) filter (where not is_pending and component = 'bonus'), 0))
  from l;
$$;
revoke all on function sim.loyalty_points(uuid) from public, anon, authenticated;
comment on function sim.loyalty_points(uuid) is 'A member''s loyalty points: available (every confirmed entry, reversals netted), pending, and the base and bonus parts. Since 20270130000000 exact numbers (at most three decimals, no trailing zeros), so whole numbers answer as before.';

create or replace function sim.loyalty_points_balance(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_legacy record;
  v_loyalty record;
begin
  select coalesce(sum(l.points) filter (where l.reverses is null and l.status <> 'settled' and sim.award_state(l.id) in ('recognized', 'approved')), 0)::bigint as confirmed,
         coalesce(sum(l.points) filter (where l.reverses is null and sim.award_state(l.id) = 'pending_review'), 0)::bigint as pending,
         coalesce(sum(-l.points) filter (where l.status = 'settled'), 0)::bigint as settled,
         coalesce(pg_catalog.jsonb_agg(distinct l.rule_version) filter (where l.reverses is null), '[]'::jsonb) as versions,
         count(*) filter (where l.reverses is null) as entries
  into v_legacy
  from sim.points_ledger l where l.member_id = p_member;
  select p.available, p.pending, p.base, p.bonus,
         coalesce((select pg_catalog.jsonb_agg(distinct x.config_version) from sim.loyalty_ledger x where x.member_id = p_member), '[]'::jsonb) as versions,
         (select count(*) from sim.loyalty_ledger x where x.member_id = p_member and x.reverses is null) as entries
  into v_loyalty
  from sim.loyalty_points(p_member) p;
  return pg_catalog.jsonb_build_object(
    'currency', 'connection_points',
    -- 20270130000000: exact (thousandths of a CP at most; whole numbers print as before).
    'balance', pg_catalog.trim_scale(v_legacy.confirmed + v_loyalty.available),
    'pending', pg_catalog.trim_scale(v_legacy.pending + v_loyalty.pending),
    'simulated', true,
    'redeemable', false,
    'valuation', 'none',
    'sources', pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('source', 'gam2-v1', 'confirmed', v_legacy.confirmed, 'pending', v_legacy.pending,
                                    'settled_simulated', v_legacy.settled, 'entries', v_legacy.entries, 'rule_versions', v_legacy.versions,
                                    'funding_class', 'legacy_as_recorded', 'financial_eligibility', 'legacy_as_recorded_simulated',
                                    'read_only', true),
      pg_catalog.jsonb_build_object('source', 'clique_loyalty', 'confirmed', v_loyalty.available, 'pending', v_loyalty.pending,
                                    'base', v_loyalty.base, 'bonus', v_loyalty.bonus, 'entries', v_loyalty.entries, 'rule_versions', v_loyalty.versions,
                                    'funding_class', 'unfunded_simulated', 'financial_eligibility', 'simulated_not_redeemable')));
end;
$$;
comment on function sim.loyalty_points_balance(uuid) is 'The one Connection Points balance of a member (both ledgers: legacy gam2-v1 as recorded, and Clique loyalty), simulated and never redeemable. Since 20270130000000 the balance, pending and the loyalty source are exact numbers with at most three decimals (thousandths of a CP; the client formats them); whole numbers answer exactly as before.';

-- ---------------------------------------------------------------------------
-- 7. Qualification: one framework for creators and supporters.

create function sim.loyalty_cp_qualification(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cs sim.loyalty_cp_settings := sim.loyalty_cp_settings_current();
  v_created timestamptz;
  v_start timestamptz;
  v_end timestamptz;
  v_total numeric;
  v_window numeric;
  v_reached timestamptz;
  v_active integer;
  v_points_ok boolean;
  v_checks jsonb;
begin
  select u.created_at into v_created from auth.users u where u.id = p_member;
  -- Each member's own start: when they joined the pilot (membership granted), else the account's creation.
  v_start := coalesce((select a.granted_at from ops.member_access a where a.user_id = p_member), v_created);
  v_end := v_start + pg_catalog.make_interval(days => cs.qualification_window_days);
  with e as (
    select x.points, x.confirmed_at,
           sum(x.points) over (order by x.confirmed_at nulls last, x.source rows between unbounded preceding and current row) as running
    from sim.split_journey_entries(p_member) x)
  select pg_catalog.trim_scale(coalesce(sum(e.points), 0)),
         pg_catalog.trim_scale(coalesce(sum(e.points) filter (where e.confirmed_at < v_end), 0)),
         min(e.confirmed_at) filter (where e.running >= cs.qualification_threshold)
  into v_total, v_window, v_reached
  from e;
  select count(*) into v_active from sim.shadow_active_days(p_member, cs.time_zone) d
  where d > ((pg_catalog.now() at time zone cs.time_zone)::date - cs.qualify_active_window_days);
  v_points_ok := case when cs.qualify_within_window_only then v_window >= cs.qualification_threshold
                      else v_total >= cs.qualification_threshold end;
  v_checks := pg_catalog.jsonb_build_object(
    'points', v_points_ok,
    'account_age', v_created <= pg_catalog.now() - pg_catalog.make_interval(days => cs.qualify_account_age_days),
    'active_days', v_active >= cs.qualify_active_days,
    'verified', exists (select 1 from auth.users u where u.id = p_member and u.email_confirmed_at is not null),
    'policies', not ops.policies_outstanding(p_member),
    'good_standing', sim.in_good_standing(p_member),
    'integrity', not exists (select 1 from sim.loyalty_review_signals s join sim.loyalty_signal_resolutions r on r.signal_id = s.id
                             where r.outcome = 'confirmed' and (s.member_id = p_member or s.creator_id = p_member)));
  return pg_catalog.jsonb_build_object(
    'threshold', cs.qualification_threshold, 'provisional', true,
    'points', v_total, 'points_milli', (v_total * 1000)::bigint,
    'remaining', pg_catalog.trim_scale(greatest(0, cs.qualification_threshold - v_total)),
    'progress', pg_catalog.trim_scale(least(1, pg_catalog.round(v_total / cs.qualification_threshold, 3))),
    'reached_at', v_reached,
    'window', pg_catalog.jsonb_build_object('days', cs.qualification_window_days, 'start', v_start, 'end', v_end,
                                            'days_left', greatest(0, pg_catalog.ceil(extract(epoch from (v_end - pg_catalog.now())) / 86400))::integer,
                                            'points', v_window, 'within_window_only', cs.qualify_within_window_only),
    'active_days', pg_catalog.jsonb_build_object('have', v_active, 'need', cs.qualify_active_days, 'in_days', cs.qualify_active_window_days),
    'account_age_days', cs.qualify_account_age_days,
    'checks', v_checks,
    'qualified', not exists (select 1 from pg_catalog.jsonb_each(v_checks) c where c.value = 'false'::jsonb),
    'in_force', sim.loyalty_cp_in_force(),
    'redeemable', false, 'valuation', 'none');
end;
$$;
revoke all on function sim.loyalty_cp_qualification(uuid) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_qualification(uuid) is 'SP-PRODUCT-005I revised (20270130000000): one qualification framework for creators and supporters: the member''s confirmed Connection Points (every source, the same entries the one balance confirms) against the threshold (500 CP by default, provisional), measured over the whole membership (founder-adopted Staging default, Dec 18, 2026; counting only the window is the setting qualify_within_window_only), with the member''s own first qualification_window_days (60) from joining reported for analytics whatever their wave, with account age, active days, a verified email, current policies, good standing and no confirmed integrity finding. Computed live, nothing recorded; never redeemable, no valuation.';

-- ---------------------------------------------------------------------------
-- 8. My Split: the member's own relationships and qualification (split_journey).

create function public.app_my_connections()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  cs sim.loyalty_cp_settings;
begin
  if not ops.feature_on('split_journey') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  cs := sim.loyalty_cp_settings_current();
  return pg_catalog.jsonb_build_object(
    'in_force', sim.loyalty_cp_in_force(),
    'period_basis', cs.period_basis, 'period_days', cs.period_days, 'active_day_minimum', cs.active_day_minimum,
    'base_points', cs.base_points,
    'tiers', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('tier', i, 'name', cs.tier_names[i], 'start_months', cs.tier_start_months[i],
                                                                      'multiplier', pg_catalog.trim_scale(cs.tier_multipliers[i])) order by i)
              from pg_catalog.generate_subscripts(cs.tier_names, 1) i),
    'relationships', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'creator_id', x.creator_id, 'username', x.username, 'display_name', x.display_name,
               'name', x.r ->> 'name', 'tier', (x.r ->> 'tier')::integer,
               'multiplier', x.r -> 'multiplier', 'multiplier_milli', (x.r ->> 'multiplier_milli')::bigint,
               'active_months', (x.r ->> 'active_months')::integer, 'credited_months', (x.r ->> 'credited_months')::integer,
               'earn_per_engagement', sim.loyalty_cp_points(cs.base_points * (x.r ->> 'multiplier_milli')::bigint),
               'period', pg_catalog.jsonb_build_object('started_at', x.r -> 'period_started_at', 'ends_at', x.r -> 'period_ends_at',
                                                       'active_days', (x.r ->> 'period_active_days')::integer,
                                                       'days_needed', (x.r ->> 'days_needed')::integer),
               'next', case when x.r -> 'next' is null or x.r -> 'next' = 'null'::jsonb then null
                            else pg_catalog.jsonb_build_object('name', x.r #>> '{next,name}', 'multiplier', x.r #> '{next,multiplier}',
                                                               'months_to_next', (x.r #>> '{next,months_to_next}')::integer) end)
             order by (x.r ->> 'multiplier_milli')::bigint desc, (x.r ->> 'active_months')::integer desc, x.display_name, x.creator_id)
      from (select m.creator_id, v.username, v.display_name, sim.loyalty_cp_relationship(cs, v_uid, m.creator_id, pg_catalog.now()) as r
            from social.clique_members m join social.visible_members v on v.id = m.creator_id
            where m.fan_id = v_uid and m.removed_at is null) x), '[]'::jsonb),
    'redeemable', false);
end;
$$;
revoke all on function public.app_my_connections() from public, anon;
grant execute on function public.app_my_connections() to authenticated;
comment on function public.app_my_connections() is 'SP-PRODUCT-005I revised (20270130000000), while split_journey is on: the signed-in member''s own relationship with each creator in their Clique (visible creators only): { in_force, period_basis, period_days, active_day_minimum, base_points, tiers: [{tier, name, start_months, multiplier}], relationships: [{creator_id, username, display_name, name, tier, multiplier, multiplier_milli, active_months, credited_months, earn_per_engagement, period: {started_at, ends_at, active_days, days_needed}, next: {name, multiplier, months_to_next} | null}], redeemable: false }, strongest first. in_force says whether multipliers apply now (live_points on with the revised engine). Points only, never money. not_available while off.';

create function public.app_my_qualification()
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
  return sim.loyalty_cp_qualification(v_uid);
end;
$$;
revoke all on function public.app_my_qualification() from public, anon;
grant execute on function public.app_my_qualification() to authenticated;
comment on function public.app_my_qualification() is 'SP-PRODUCT-005I revised (20270130000000), while split_journey is on: the signed-in member''s own qualification progress: { threshold, provisional, points, points_milli, remaining, progress (0 to 1), reached_at, window: {days, start, end, days_left, points, within_window_only}, active_days: {have, need, in_days}, account_age_days, checks: {points, account_age, active_days, verified, policies, good_standing, integrity}, qualified, in_force, redeemable: false, valuation: none }. Never money. not_available while off.';

-- ---------------------------------------------------------------------------
-- 9. Founder only (owner, SQL editor): leaderboard data, the shadow reconciliation, risk and the simulated pool.

-- A member's confirmed points by leaderboard category: supporters (their own qualified engagement: Clique views,
-- progression, Boost, supporter), creators (engagement received: views of their posts, reaction shares, creator) and
-- other (referrals, recognition, earlier rules); overall is all of them. Data only: privacy, opt-in and minimum group
-- sizes belong to the board.
create function sim.loyalty_cp_category_totals(p_member uuid, p_since timestamptz default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with e as (
    -- One mapping (sim.loyalty_cp_source_category); an excluded source (referrals) or an unknown one counts in no
    -- category and not in overall.
    select sim.loyalty_cp_source_category(x.source) as category, x.points
    from sim.split_journey_entries(p_member) x
    where (p_since is null or x.confirmed_at >= p_since) and sim.loyalty_cp_source_category(x.source) in ('supporter', 'creator', 'other'))
  select pg_catalog.jsonb_build_object(
    'overall', pg_catalog.trim_scale(coalesce(sum(e.points), 0)),
    'supporters', pg_catalog.trim_scale(coalesce(sum(e.points) filter (where e.category = 'supporter'), 0)),
    'creators', pg_catalog.trim_scale(coalesce(sum(e.points) filter (where e.category = 'creator'), 0)),
    'other', pg_catalog.trim_scale(coalesce(sum(e.points) filter (where e.category = 'other'), 0)))
  from e;
$$;
revoke all on function sim.loyalty_cp_category_totals(uuid, timestamptz) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_category_totals(uuid, timestamptz) is 'SP-PRODUCT-005I revised (20270130000000), owner only: a member''s confirmed points (since p_since, or all) by leaderboard category: overall (combined eligible points), creators (creator-side sources), supporters (supporter sources), other (recognition, earlier rules: in overall only), each source by sim.loyalty_cp_source_category; referral points count nowhere here (excluded from every board, founder decision Dec 18, 2026; they stay in the member''s balance) and an unknown source counts nowhere (fail closed). Exact. Data only: the board applies opt-in, privacy and minimum group sizes.';

create function sim.loyalty_cp_leaderboard_totals(p_since timestamptz default null)
returns table (member_id uuid, overall numeric, creators numeric, supporters numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select m.member_id, (t ->> 'overall')::numeric, (t ->> 'creators')::numeric, (t ->> 'supporters')::numeric
  from (select l.member_id from sim.loyalty_ledger l union select p.member_id from sim.points_ledger p where p.member_id is not null) m
  cross join lateral sim.loyalty_cp_category_totals(m.member_id, p_since) t
  where (t ->> 'overall')::numeric > 0;
$$;
revoke all on function sim.loyalty_cp_leaderboard_totals(timestamptz) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_leaderboard_totals(timestamptz) is 'SP-PRODUCT-005I revised (20270130000000), owner only: every member''s confirmed points since p_since (or all) for the leaderboards: overall, creators (Top Creators), supporters (Top Supporters). Data only: the board decides who may be shown (opt-in, privacy version, exclusions, minimum group sizes, rounding of others'' points).';

-- The shadow reconciliation: for every revised award (in the window), recompute what the live path should have
-- recorded from the qualified engagements and the configuration version it ran under, independently of the live
-- functions (the pair's engagements as they stood when the award was made, the active months, the tier and multiplier,
-- the viewer's points and the creator side's split), and compare it with the award record and the ledger rows written.
create function sim.loyalty_cp_reconcile(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c sim.loyalty_cp_awards;
  cs sim.loyalty_cp_settings;
  v_first bigint;
  v_start timestamptz;
  v_cur integer;
  v_credited integer;
  v_months integer;
  v_tier integer;
  v_viewer bigint;
  v_creator bigint;
  v_original bigint;
  v_withheld bigint;
  v_half bigint;
  v_got jsonb;
  v_diff jsonb := '[]'::jsonb;
  v_count integer := 0;
  v_sum jsonb := '{"viewer": 0, "creator": 0, "original": 0, "withheld": 0}'::jsonb;
begin
  for c in select x.* from sim.loyalty_cp_awards x
           where (p_from is null or x.qualified_at >= p_from) and (p_to is null or x.qualified_at < p_to)
           order by x.award_id loop
    v_count := v_count + 1;
    cs := sim.loyalty_cp_settings_version(c.settings_version);
    if cs.version is null then
      v_diff := v_diff || pg_catalog.jsonb_build_object('award', c.award_id, 'check', 'settings_version_missing', 'version', c.settings_version);
      continue;
    end if;
    select min(l.id) into v_first from sim.loyalty_ledger l where l.award_id = c.award_id;
    -- The pair's engagements as they stood when this award was made: earlier awards, issued or held, not declined or
    -- reversed by then, since history_since, outside the rejoin cooldown.
    with e as (
      select a.qualified_at as at from sim.loyalty_awards a
      where c.creator_id is not null and a.member_id = c.viewer_id and a.creator_id = c.creator_id
        and a.id < c.award_id and a.qualified_at < c.qualified_at and a.outcome <> 'not_awarded'
        and (cs.history_since is null or a.qualified_at >= cs.history_since)
        and not exists (select 1 from sim.loyalty_ledger l where l.award_id = a.id and l.status in ('rejected', 'reversal')
                        and case when v_first is null then l.created_at <= c.created_at else l.id < v_first end)
        and not exists (select 1 from social.clique_members m
                        where m.fan_id = a.member_id and m.creator_id = a.creator_id and m.added_at <= a.qualified_at
                          and a.qualified_at < m.added_at + (cs.rejoin_cooldown_days || ' days')::interval
                          and exists (select 1 from social.clique_members o where o.fan_id = m.fan_id and o.creator_id = m.creator_id
                                      and o.id <> m.id and o.removed_at is not null and o.removed_at <= m.added_at))),
    s as (select coalesce(min(e.at), c.qualified_at) as start from e),
    k as (select case when cs.period_basis = 'calendar_month'
                      then (pg_catalog.date_part('year', e.at at time zone cs.time_zone) * 12 + pg_catalog.date_part('month', e.at at time zone cs.time_zone)
                            - pg_catalog.date_part('year', s.start at time zone cs.time_zone) * 12 - pg_catalog.date_part('month', s.start at time zone cs.time_zone))::integer
                      else pg_catalog.floor(pg_catalog.date_part('epoch', e.at - s.start) / 86400 / cs.period_days)::integer end as idx,
                 (e.at at time zone cs.time_zone)::date as d
          from e, s),
    cur as (select case when cs.period_basis = 'calendar_month'
                        then (pg_catalog.date_part('year', c.qualified_at at time zone cs.time_zone) * 12 + pg_catalog.date_part('month', c.qualified_at at time zone cs.time_zone)
                              - pg_catalog.date_part('year', s.start at time zone cs.time_zone) * 12 - pg_catalog.date_part('month', s.start at time zone cs.time_zone))::integer
                        else pg_catalog.floor(pg_catalog.date_part('epoch', c.qualified_at - s.start) / 86400 / cs.period_days)::integer end as idx,
                   s.start from s)
    select cur.start, cur.idx,
           (select count(*) from (select k.idx, count(distinct k.d) as d from k where k.idx < cur.idx group by k.idx) z
            where z.d >= cs.active_day_minimum
               -- The adaptive rule for infrequent posters: the creator published on 1 to active_day_minimum - 1 local
               -- days of the period, and the viewer engaged on at least as many days.
               or (cs.adaptive_infrequent and exists (
                     select 1 from (select count(distinct (p.created_at at time zone cs.time_zone)::date) as n
                                    from social.posts p
                                    where p.author_id = c.creator_id
                                      and p.created_at >= case when cs.period_basis = 'calendar_month'
                                                               then (pg_catalog.date_trunc('month', cur.start at time zone cs.time_zone) + pg_catalog.make_interval(months => z.idx)) at time zone cs.time_zone
                                                               else cur.start + pg_catalog.make_interval(days => cs.period_days * z.idx) end
                                      and p.created_at < case when cs.period_basis = 'calendar_month'
                                                              then (pg_catalog.date_trunc('month', cur.start at time zone cs.time_zone) + pg_catalog.make_interval(months => z.idx + 1)) at time zone cs.time_zone
                                                              else cur.start + pg_catalog.make_interval(days => cs.period_days * (z.idx + 1)) end) q
                     where q.n between 1 and cs.active_day_minimum - 1 and z.d >= q.n)))::integer
    into v_start, v_cur, v_credited
    from cur;
    v_months := v_credited + 1;
    v_tier := (select max(i) from pg_catalog.generate_subscripts(cs.tier_start_months, 1) i where cs.tier_start_months[i] <= v_months);
    v_viewer := (cs.base_points * cs.tier_multipliers[v_tier] * 1000)::bigint;
    v_half := v_viewer / 2;
    v_creator := case when c.attribution in ('post', 'original_deleted', 'original_account_deleted') then v_viewer else v_viewer - v_half end;
    v_original := case when c.attribution = 'reaction_active' then v_half else 0 end;
    v_withheld := v_viewer - v_creator - v_original;
    if v_start is distinct from c.relationship_start or v_cur <> c.period_index or v_credited <> c.credited_months or v_tier <> c.tier
       or v_viewer <> c.viewer_milli or v_viewer <> c.creator_side_milli or v_creator <> c.creator_milli or v_original <> c.original_milli
       or v_withheld <> c.withheld_milli then
      v_diff := v_diff || pg_catalog.jsonb_build_object('award', c.award_id, 'check', 'recomputed',
        'expected', pg_catalog.jsonb_build_object('start', v_start, 'period', v_cur, 'credited_months', v_credited, 'tier', v_tier,
                                                  'viewer_milli', v_viewer, 'creator_milli', v_creator, 'original_milli', v_original, 'withheld_milli', v_withheld),
        'recorded', pg_catalog.jsonb_build_object('start', c.relationship_start, 'period', c.period_index, 'credited_months', c.credited_months,
                                                  'tier', c.tier, 'viewer_milli', c.viewer_milli, 'creator_milli', c.creator_milli,
                                                  'original_milli', c.original_milli, 'withheld_milli', c.withheld_milli));
    end if;
    -- What the live path wrote: the award's points and its issuance rows (none for a Splitpost-managed sample account).
    select pg_catalog.jsonb_build_object(
             'award', (select (a.base_points * 1000)::bigint from sim.loyalty_awards a where a.id = c.award_id),
             'supporter', (select (l.points * 1000)::bigint from sim.loyalty_ledger l where l.award_id = c.award_id and l.reverses is null and l.component = 'supporter' and l.member_id = c.viewer_id),
             'creator', (select (l.points * 1000)::bigint from sim.loyalty_ledger l where l.award_id = c.award_id and l.reverses is null and l.component in ('creator', 'reaction_author_share') and l.member_id = c.creator_id),
             'original', (select (l.points * 1000)::bigint from sim.loyalty_ledger l where l.award_id = c.award_id and l.reverses is null and l.component = 'reaction_original_share' and l.member_id = c.original_creator_id),
             'rows', (select count(*) from sim.loyalty_ledger l where l.award_id = c.award_id and l.reverses is null))
    into v_got;
    if (v_got ->> 'award')::bigint <> c.viewer_milli
       or coalesce((v_got ->> 'supporter')::bigint, c.viewer_milli) <> c.viewer_milli
       or coalesce((v_got ->> 'creator')::bigint, c.creator_milli) <> c.creator_milli
       or coalesce((v_got ->> 'original')::bigint, c.original_milli) <> c.original_milli
       or (v_got ->> 'rows')::integer <> c.rows_written
       or ((v_got ->> 'creator') is null and c.creator_milli > 0 and c.rows_written = 3) then
      v_diff := v_diff || pg_catalog.jsonb_build_object('award', c.award_id, 'check', 'ledger', 'written', v_got,
                                                        'recorded', pg_catalog.jsonb_build_object('viewer_milli', c.viewer_milli, 'creator_milli', c.creator_milli,
                                                                                                  'original_milli', c.original_milli));
    end if;
    v_sum := pg_catalog.jsonb_build_object('viewer', (v_sum ->> 'viewer')::bigint + c.viewer_milli, 'creator', (v_sum ->> 'creator')::bigint + c.creator_milli,
                                           'original', (v_sum ->> 'original')::bigint + c.original_milli, 'withheld', (v_sum ->> 'withheld')::bigint + c.withheld_milli);
  end loop;
  return pg_catalog.jsonb_build_object(
    'ok', pg_catalog.jsonb_array_length(v_diff) = 0, 'awards_checked', v_count, 'differences', pg_catalog.jsonb_array_length(v_diff),
    'first_differences', (select coalesce(pg_catalog.jsonb_agg(d), '[]'::jsonb) from (select d from pg_catalog.jsonb_array_elements(v_diff) d limit 100) z),
    'totals_milli', v_sum, 'from', p_from, 'to', p_to, 'checked_at', pg_catalog.now(),
    'note', 'Recomputed from the qualified engagements under each award''s configuration version, independently of the live functions; thousandths of a CP. Simulated, never redeemable.');
end;
$$;
revoke all on function sim.loyalty_cp_reconcile(timestamptz, timestamptz) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_reconcile(timestamptz, timestamptz) is 'SP-PRODUCT-005I revised (20270130000000), owner only: the shadow reconciliation of the revised engine: every revised award in the window recomputed independently from the pair''s qualified engagements as they stood then and the configuration version it ran under (start, period, credited months, tier, viewer points, creator side split), compared with the award record, the award''s points and the ledger rows written. ok, the differences (first 100) and the totals in thousandths.';

-- Holds and their outcomes: how many awards each hold kind held (view_ring, closed_cluster and the earlier kinds), how
-- many the founder released (a false positive), declined or later reversed, and those still open; genuine members
-- (account class actual) apart; the open queue; the closed cluster flags; the review alerts; emergency ceiling refusals.
create function sim.loyalty_cp_risk_report(p_days integer default 28)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with w as (select pg_catalog.now() - pg_catalog.make_interval(days => greatest(1, least(coalesce(p_days, 28), 3660))) as since),
  h as (
    select a.id, k.kind, sim.loyalty_award_state(a.id) as state, c.viewer_class, c.creator_class, c.ring
    from sim.loyalty_cp_awards c join sim.loyalty_awards a on a.id = c.award_id
    cross join lateral unnest(a.hold_reasons) k(kind)
    where a.outcome = 'pending_review' and c.qualified_at > (select since from w)),
  g as (
    select h.kind, h.viewer_class = 'actual' as genuine, count(*) as held,
           count(*) filter (where h.state = 'pending_review') as open,
           count(*) filter (where h.state = 'issued') as released,
           count(*) filter (where h.state = 'rejected') as declined,
           count(*) filter (where h.state = 'reversed') as reversed
    from h group by 1, 2)
  select pg_catalog.jsonb_build_object(
    'days', p_days,
    'by_kind', coalesce((select pg_catalog.jsonb_object_agg(x.kind, x.j) from (
        select g.kind, pg_catalog.jsonb_build_object(
                 'held', sum(g.held), 'open', sum(g.open), 'released', sum(g.released), 'declined', sum(g.declined), 'reversed', sum(g.reversed),
                 'false_positive_rate', case when sum(g.released + g.declined + g.reversed) > 0
                                             then pg_catalog.round(sum(g.released) / sum(g.released + g.declined + g.reversed), 3) end,
                 'genuine_held', sum(g.held) filter (where g.genuine), 'genuine_released', sum(g.released) filter (where g.genuine)) as j
        from g group by g.kind) x), '{}'::jsonb),
    'genuine_false_positive_rate', (select case when sum(g.released + g.declined + g.reversed) > 0
                                                then pg_catalog.round(sum(g.released) / sum(g.released + g.declined + g.reversed), 3) end
                                    from g where g.genuine),
    'open', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('award', o.id, 'kinds', o.kinds, 'viewer_class', o.viewer_class,
                                                                                 'creator_class', o.creator_class, 'evidence', o.ring) order by o.id)
                      from (select h.id, pg_catalog.array_agg(h.kind order by h.kind) as kinds, min(h.viewer_class) as viewer_class,
                                   min(h.creator_class) as creator_class, (pg_catalog.array_agg(h.ring))[1] as ring
                            from h where h.state = 'pending_review' group by h.id order by h.id limit 50) o), '[]'::jsonb),
    'cluster_flags', pg_catalog.jsonb_build_object(
      'open', (select count(*) from sim.loyalty_cp_cluster_flags f where f.cleared_at is null),
      'cleared', (select count(*) from sim.loyalty_cp_cluster_flags f where f.cleared_at is not null),
      'open_list', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                               'account', f.account_id, 'flagged_at', f.flagged_at, 'class', analytics.class_for(f.account_id),
                               'accounts', f.evidence -> 'accounts', 'reciprocal_share', f.evidence -> 'reciprocal_share',
                               'closure', f.evidence -> 'closure') order by f.flagged_at)
                             from sim.loyalty_cp_cluster_flags f where f.cleared_at is null), '[]'::jsonb)),
    'alerts', pg_catalog.jsonb_build_object(
      'by_kind', coalesce((select pg_catalog.jsonb_object_agg(z.kind, z.n) from (
                             select l.kind, count(*) as n from sim.loyalty_cp_alerts l where l.created_at > (select since from w) group by l.kind) z), '{}'::jsonb),
      'latest', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('kind', l.kind, 'day', l.day, 'account', l.account_id,
                                                                                    'creator', l.creator_id, 'engagements', l.engagements,
                                                                                    'threshold', l.threshold) order by l.id desc)
                          from (select * from sim.loyalty_cp_alerts l where l.created_at > (select since from w) order by l.id desc limit 50) l), '[]'::jsonb)),
    'ceiling_refusals', coalesce((select pg_catalog.jsonb_object_agg(z.k, z.n) from (
                           select a.integrity #>> '{issuance,ceiling}' as k, count(*) as n from sim.loyalty_awards a
                           where a.outcome = 'not_awarded' and a.reason = 'emergency_limit' and a.integrity ? 'issuance'
                             and a.qualified_at > (select since from w) group by 1) z), '{}'::jsonb),
    'settings', (select pg_catalog.jsonb_build_object(
                   'cluster_enabled', s.cluster_enabled, 'ceiling_viewer_daily', s.ceiling_viewer_daily, 'ceiling_pair_daily', s.ceiling_pair_daily,
                   'ceiling_platform_multiple', s.ceiling_platform_multiple, 'review_viewer_daily', s.review_viewer_daily,
                   'review_pair_daily', s.review_pair_daily, 'review_creator_multiple', s.review_creator_multiple)
                 from sim.loyalty_cp_settings s where s.id),
    'note', 'A released hold is counted as a false positive; declined and reversed holds as confirmed. Alerts hold nothing. Simulated points only.');
$$;
revoke all on function sim.loyalty_cp_risk_report(integer) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_risk_report(integer) is 'SP-PRODUCT-005I revised (20270130000000), owner only: the revised engine''s holds over the last p_days by kind (view_ring, closed_cluster and the earlier kinds) with released, declined, reversed and open, the false-positive rate (released over decided), genuine members apart, the open queue with its evidence, the closed cluster flags, the review alerts (no hold) and the emergency ceiling refusals by ceiling. Never a member''s view.';

-- The simulated reward pool (research, founder only): CA$3 per 1,000 qualified engagements (both participants
-- together), allocated 50/50 to the supporter and creator sides; each side's CP share it in proportion. Multipliers
-- change each member's share, never the pool.
create function sim.loyalty_cp_pool_simulation(p_from timestamptz default null, p_to timestamptz default null, p_cents_per_1000 numeric default 300)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with a as (
    select c.* from sim.loyalty_cp_awards c
    where (p_from is null or c.qualified_at >= p_from) and (p_to is null or c.qualified_at < p_to)
      and sim.loyalty_award_state(c.award_id) = 'issued'),
  t as (select count(*) as engagements, coalesce(sum(a.viewer_milli), 0) as supporter_milli,
               coalesce(sum(a.creator_milli + a.original_milli), 0) as creator_milli, coalesce(sum(a.withheld_milli), 0) as withheld_milli,
               coalesce(avg(a.multiplier), 0) as avg_multiplier from a)
  select pg_catalog.jsonb_build_object(
    'qualified_engagements', t.engagements,
    'pool_cents', pg_catalog.round(t.engagements * p_cents_per_1000 / 1000, 2),
    'supporter_pool_cents', pg_catalog.round(t.engagements * p_cents_per_1000 / 2000, 2),
    'creator_pool_cents', pg_catalog.round(t.engagements * p_cents_per_1000 / 2000, 2),
    'supporter_cp', sim.loyalty_cp_points(t.supporter_milli::bigint), 'creator_cp', sim.loyalty_cp_points(t.creator_milli::bigint),
    'withheld_cp', sim.loyalty_cp_points(t.withheld_milli::bigint),
    'average_multiplier', pg_catalog.round(t.avg_multiplier, 3),
    'supporter_cents_per_1000_cp', case when t.supporter_milli > 0 then pg_catalog.round(t.engagements * p_cents_per_1000 / 2000 / (t.supporter_milli / 1000000.0), 4) end,
    'creator_cents_per_1000_cp', case when t.creator_milli > 0 then pg_catalog.round(t.engagements * p_cents_per_1000 / 2000 / (t.creator_milli / 1000000.0), 4) end,
    'unresolved', pg_catalog.jsonb_build_array('referral funding (10 CP per referral is outside the engagement pool)',
                                               'withheld creator side (its share of the creator pool is not allocated here)',
                                               'earlier rules and unqualified members'' points'),
    'research_only', true, 'redeemable', false)
  from t;
$$;
revoke all on function sim.loyalty_cp_pool_simulation(timestamptz, timestamptz, numeric) from public, anon, authenticated, service_role;
comment on function sim.loyalty_cp_pool_simulation(timestamptz, timestamptz, numeric) is 'SP-PRODUCT-005I revised (20270130000000), owner only, research: the simulated pool for confirmed revised awards in the window: CA$3 (300 cents) per 1,000 qualified engagements, half to the supporter side and half to the creator side, the cents per 1,000 CP on each side (the multipliers change each member''s share, never the pool), the average multiplier, and what the model leaves unresolved. No entitlement, redemption or payout; never shown to members.';

-- ---------------------------------------------------------------------------
-- 10. The split journey's sources and achievements with the revised engine (exact; earlier answers unchanged).

drop function sim.split_journey_entries(uuid);
create function sim.split_journey_entries(p_member uuid)
returns table (source text, points numeric, confirmed_at timestamptz)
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
                              else y.points end, sim.loyalty_confirmed_at(y.id)
  from loyal y where y.component = 'base'
  union all
  select 'progression', (y.points - least(y.points, coalesce((select f.points from first_level f), y.points))), sim.loyalty_confirmed_at(y.id)
  from loyal y where y.component = 'base' and y.live
  union all
  select 'boost', y.points, sim.loyalty_confirmed_at(y.id) from loyal y where y.component = 'bonus'
  union all
  -- The creator side: the reaction attribution (the reaction author's share, or the original creator's share of a
  -- reaction to their post), else views of the member's posts.
  select case when y.component = 'reaction_share'
                or exists (select 1 from sim.loyalty_live_shares s
                           where s.award_id = y.award_id and s.attribution <> 'post' and s.original_creator_id = p_member)
              then 'reaction_attribution' else 'creator_views' end,
         y.points, sim.loyalty_confirmed_at(y.id)
  from loyal y where y.component in ('creator_share', 'reaction_share')
  union all
  -- 20270130000000: the revised engine's sources, each its own key (supporter, creator, reaction_author_share,
  -- reaction_original_share), exact.
  select y.component, y.points, sim.loyalty_confirmed_at(y.id)
  from loyal y where y.component in ('supporter', 'creator', 'reaction_author_share', 'reaction_original_share')
  union all
  select case when l.action in ('qualified_referral', 'own_audience_referral') and l.economy then 'qualified_referral'
              when l.action = 'feedback_recognition' then 'feedback_recognition'
              else 'legacy' end,
         l.points::numeric, sim.award_confirmed_at(l.id)
  from sim.points_ledger l
  where l.member_id = p_member and l.reverses is null and l.points > 0 and l.status <> 'settled'
    and sim.award_state(l.id) in ('recognized', 'approved');
$$;
comment on function sim.split_journey_entries(uuid) is 'SP-PRODUCT-005D (20270129400000): a member''s confirmed entries of both ledgers with their source key (clique_views, progression, boost, creator_views, reaction_attribution, qualified_referral, feedback_recognition, legacy) and confirmation time. Since 20270130000000 exact (numeric) and with the revised engine''s keys supporter, creator, reaction_author_share and reaction_original_share. Read only. Server use only.';
revoke all on function sim.split_journey_entries(uuid) from public, anon, authenticated, service_role;

create or replace function sim.split_journey_sources(p_member uuid)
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
    ('feedback_recognition', 'Feedback recognition', 'other', 7), ('legacy', 'Earlier rules', 'other', 8),
    -- 20270130000000: the revised engine's sources (after the earlier ones, so earlier answers keep their order).
    ('supporter', 'Supporting creators', 'audience', 9), ('creator', 'Engagement with your posts', 'creator', 10),
    ('reaction_author_share', 'Your reactions (50/50 Split)', 'creator', 11),
    ('reaction_original_share', 'Reactions to your posts (50/50 Split)', 'creator', 12)),
  t as (select e.source, pg_catalog.trim_scale(sum(e.points)) as points from sim.split_journey_entries(p_member) e group by e.source)
  select pg_catalog.jsonb_build_object('sources', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key', k.source, 'label', k.label, 'side', k.side, 'points', t.points) order by k.ord)
    from k join t on t.source = k.source where t.points > 0), '[]'::jsonb));
$$;
comment on function sim.split_journey_sources(uuid) is 'SP-PRODUCT-005D (20270129400000): { sources: [{key, label, side, points}] }, confirmed points only, sources with points only. Since 20270130000000 exact (at most three decimals) and with the revised engine''s sources (supporter: audience; creator, reaction_author_share, reaction_original_share: creator). Server use only.';

create or replace function sim.split_journey_achievements(p_member uuid)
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
  -- 20270130000000: the revised engine's threshold (provisional) while it is in force; otherwise as before.
  q as (select case when sim.loyalty_cp_in_force() then (select c.qualification_threshold from sim.loyalty_cp_settings c where c.id)
                    else s.qualification_threshold end as threshold,
               sim.loyalty_cp_in_force() or s.threshold_provisional as provisional
        from sim.loyalty_live_settings s where s.id),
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
    -- 20270130000000: relationship tiers reached under the revised engine (the creator is never named).
    select 'connection_' || c.tier, 'Reached ' || min(c.tier_name) || ' with a creator', 'relationship', min(c.created_at), null::bigint
    from sim.loyalty_cp_awards c
    where c.viewer_id = p_member and c.tier > 1 and sim.loyalty_award_state(c.award_id) in ('issued', 'recognized', 'approved')
    group by c.tier
    union all
    select 'first_referral', 'First qualified referral', 'referral', min(e.confirmed_at), null::bigint
    from e where e.source = 'qualified_referral' having count(*) > 0
    union all
    select 'first_creator_points', 'First points from views of your posts', 'creator', min(e.confirmed_at), null::bigint
    from e where e.source in ('creator_views', 'creator') having count(*) > 0
    union all
    select 'first_reaction_points', 'First points from a reaction (50/50 Split)', 'creator', min(e.confirmed_at), null::bigint
    from e where e.source in ('reaction_attribution', 'reaction_author_share', 'reaction_original_share') having count(*) > 0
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
comment on function sim.split_journey_achievements(uuid) is 'SP-PRODUCT-005D (20270129400000): a member''s achievements from their confirmed points: levels and the (provisional) threshold reached, relationship levels reached with a creator (never named), the first qualified referral, the first creator-side and reaction points; then the next level and the threshold still ahead (achieved_at null). Since 20270130000000 the threshold is the revised engine''s while it is in force, and its relationship tiers count (connection_<tier>). Recognition only. Server use only.';

