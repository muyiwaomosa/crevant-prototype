-- SP-MVP-EXT-001 stream C2: the configurable Clique loyalty engine
-- (founder direction of Dec 3, second message, sections 7 and 8; 7.12
-- authorizes these foundations). FOUNDATIONS ONLY, BUILT INACTIVE behind the
-- new switch clique_loyalty (created OFF). Every value below is ILLUSTRATIVE
-- and NOT APPROVED: the seeded configuration is marked approved = false and
-- the earning structure (sections 7.2, 7.3) is still being evaluated.
--
-- What it does, once the switch is on:
--   1. Versioned configuration (sim.loyalty_configs, append-only; the version
--      in force in sim.loyalty_settings) that sets, independently:
--        base earning     base points per eligible post, and an optional base
--                         cap (off by default: uncapped);
--        bonus earning    none, a boosted post allocation, a periodic
--                         consistency bonus or a diminishing rate, with an
--                         optional bonus budget per member;
--        progression      consistency against each creator's own cadence (a
--                         period with no new posts is neutral; a creator who
--                         posts little is judged on their latest posts), an
--                         introductory benefit, grace for member absence and
--                         a label for long creator silence (progress is never
--                         lost to it);
--        ordinary limits  optional, off by default;
--      and, separately, emergency controls (sim.loyalty_emergency: hold all
--      new awards, a platform-wide and a per-creator daily ceiling, hold or
--      decline past them), all off.
--   2. The award path from a stream C qualification (sim.reading_qualifications,
--      20270106000000): one award per member and canonical post (a unique
--      constraint), never for one's own posts, only for a creator in the
--      member's Clique at the time of the qualified view, within the earning
--      slots (at most 25 creators earn; a slot freed by an ordinary removal
--      cools down before it earns again; removal for safety never costs a
--      slot, and removal is never blocked), only for new content (a window
--      after publication, and published after the creator joined the Clique).
--      Likes, comments, saves, reposts and repeated opens never reach it.
--      Integrity signals hold an award for review (accurately reported as
--      pending). Base and bonus are separate entries of the same Connection
--      Points currency in an append-only ledger with the existing pattern
--      (source keys, decision and reversal rows); the legacy gam2-v1 ledger
--      (sim.points_ledger) is not written or changed.
--   3. Immediate server-confirmed feedback: the award answers base, bonus,
--      total, boost status, progress and, when nothing is awarded, a reason
--      and a member-facing explanation key.
--   4. Canonical posts: reposts already point to the original; an exact
--      duplicate of the author's earlier post (same normalized text and media)
--      counts as that post. Near duplicates have a review-signal interface
--      (sim.loyalty_near_duplicate_signal, no detector yet).
--
-- What it never does: read intel.*, taxonomy.* or focus.* (classification is
-- not a financial eligibility mechanism; check 072); write or change
-- sim.points_ledger, sim.point_rules, sim.reward_settings (paused, caps),
-- sim.connection_rules, sim.unrewarded or any other existing reward control;
-- award anything while the switch is off or rewards are paused (both refuse,
-- recording nothing). Pilot points are simulated, have no monetary value and
-- are not redeemable.
--
-- Privacy: function-only access (no table grants), owner-only member reads,
-- cascade deletion with the account. Never read by ads, Discover, Home,
-- creator insights or classification (check 072).

-- ---------------------------------------------------------------------------
-- 1. The switch, off (the M6 widening pattern, 20261231900000).

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('clique_loyalty' = any (v_list)) then
    v_list := v_list || 'clique_loyalty'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('clique_loyalty', false);

-- ---------------------------------------------------------------------------
-- 2. Versioned configuration (illustrative, not approved) and the version in force.

create table sim.loyalty_configs (
  version                        text primary key check (version ~ '^[a-z0-9][a-z0-9._-]{0,31}$'),
  approved                       boolean not null default false,
  currency                       text not null default 'connection_points' check (currency = 'connection_points'),
  period_anchor                  timestamptz not null,
  time_zone                      text not null check (char_length(time_zone) between 1 and 64),
  -- Base earning. The cap is off unless enabled: uncapped legitimate base earning.
  base_points                    integer not null check (base_points between 0 and 1000),
  base_cap_enabled               boolean not null default false,
  base_cap_posts_per_creator     integer check (base_cap_posts_per_creator > 0),
  base_cap_posts_per_member      integer check (base_cap_posts_per_member > 0),
  base_cap_period_days           integer check (base_cap_period_days between 1 and 90),
  -- Bonus earning (loyalty benefits), in the same currency.
  bonus_mechanism                text not null check (bonus_mechanism in ('none', 'boosted_allocation', 'periodic_consistency', 'diminishing_rate')),
  intro_multiplier               numeric(4, 2) not null check (intro_multiplier between 1 and 10),
  boost_multiplier               numeric(4, 2) not null check (boost_multiplier between 1 and 10),
  bonus_period_days              integer not null check (bonus_period_days between 1 and 90),
  boost_allocation_posts         integer check (boost_allocation_posts between 1 and 1000),
  diminishing_rates              numeric(4, 3)[] check (diminishing_rates is null or (pg_catalog.cardinality(diminishing_rates) between 1 and 50
                                                        and 0 < all (diminishing_rates) and 1 >= all (diminishing_rates))),
  periodic_bonus_intro           integer check (periodic_bonus_intro between 0 and 10000),
  periodic_bonus_boosted         integer check (periodic_bonus_boosted between 0 and 10000),
  member_bonus_budget            integer check (member_bonus_budget > 0),
  -- Relationship progression, against each creator's own cadence.
  consistency_period_days        integer not null check (consistency_period_days between 1 and 90),
  consistency_share              numeric(3, 2) not null check (consistency_share > 0 and consistency_share <= 1),
  consistency_min_latest_posts   integer not null check (consistency_min_latest_posts between 1 and 50),
  intro_credits                  integer not null check (intro_credits between 1 and 100),
  boost_credits                  integer not null check (boost_credits between 1 and 100),
  max_credits                    integer not null check (max_credits between 1 and 1000),
  member_absence_grace_periods   integer not null check (member_absence_grace_periods between 0 and 52),
  grace_window_periods           integer not null check (grace_window_periods between 1 and 104),
  miss_penalty_credits           integer not null check (miss_penalty_credits between 0 and 100),
  creator_silence_grace_periods  integer check (creator_silence_grace_periods between 0 and 104),
  -- Eligibility.
  new_content_window_hours       integer not null check (new_content_window_hours between 1 and 2160),
  require_post_after_clique_join boolean not null,
  max_earning_creators           integer not null check (max_earning_creators between 1 and 100),
  replacement_cooldown_hours     integer not null check (replacement_cooldown_hours between 0 and 8760),
  -- Review holds (integrity signals: a hold pauses, it never takes anything).
  hold_flag_kinds                text[] not null default '{}',
  hold_flag_lookback_days        integer not null check (hold_flag_lookback_days between 1 and 365),
  -- Ordinary limits: optional, off by default.
  ordinary_limits_enabled        boolean not null default false,
  ordinary_member_daily_points   integer check (ordinary_member_daily_points > 0),
  ordinary_creator_daily_points  integer check (ordinary_creator_daily_points > 0),
  source                         text not null check (char_length(source) between 3 and 300),
  created_by                     text not null default 'migration',
  created_at                     timestamptz not null default pg_catalog.now(),
  constraint loyalty_configs_multipliers check (boost_multiplier >= intro_multiplier),
  constraint loyalty_configs_credits check (boost_credits >= intro_credits and max_credits >= boost_credits),
  constraint loyalty_configs_base_cap check (not base_cap_enabled
    or (base_cap_period_days is not null and (base_cap_posts_per_creator is not null or base_cap_posts_per_member is not null))),
  constraint loyalty_configs_bonus check (case bonus_mechanism
    when 'boosted_allocation' then boost_allocation_posts is not null
    when 'diminishing_rate' then diminishing_rates is not null
    when 'periodic_consistency' then periodic_bonus_intro is not null and periodic_bonus_boosted is not null
    else true end),
  constraint loyalty_configs_ordinary check (not ordinary_limits_enabled
    or ordinary_member_daily_points is not null or ordinary_creator_daily_points is not null)
);
comment on table sim.loyalty_configs is 'SP-MVP-EXT-001 C2 (20270110000000): versioned Clique loyalty configuration. Base earning, bonus earning, relationship progression, ordinary limits and review holds are each set independently; emergency controls live apart (sim.loyalty_emergency). Append-only: a change is a new version. approved = false means the values are illustrative and not approved by the founder (founder direction Dec 3, 7.2 and 7.12).';
create trigger loyalty_configs_append_only before update or delete on sim.loyalty_configs
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

-- Illustrative values only (founder direction 7.2: 4 base points, a 2x boost on
-- a defined number of posts), NOT approved economic parameters.
insert into sim.loyalty_configs (
  version, approved, period_anchor, time_zone,
  base_points, base_cap_enabled,
  bonus_mechanism, intro_multiplier, boost_multiplier, bonus_period_days, boost_allocation_posts,
  consistency_period_days, consistency_share, consistency_min_latest_posts, intro_credits, boost_credits, max_credits,
  member_absence_grace_periods, grace_window_periods, miss_penalty_credits, creator_silence_grace_periods,
  new_content_window_hours, require_post_after_clique_join, max_earning_creators, replacement_cooldown_hours,
  hold_flag_kinds, hold_flag_lookback_days, ordinary_limits_enabled, source)
values (
  'loyalty-v0', false, '2026-01-05 00:00:00-05', 'America/Toronto',
  4, false,
  'boosted_allocation', 1.50, 2.00, 7, 3,
  7, 0.50, 3, 1, 4, 8,
  2, 8, 2, 4,
  168, true, 25, 336,
  array['artificial_playback', 'reciprocal_engagement', 'pair_concentration'], 14, false,
  'Illustrative values, NOT approved: founder direction Dec 3 section 7.2 example and 06-LOYALTY-REWARDS.md 4.2 to 4.6');

create table sim.loyalty_settings (
  id             boolean primary key default true check (id),
  config_version text not null references sim.loyalty_configs (version),
  updated_at     timestamptz not null default pg_catalog.now(),
  updated_by     text not null default 'migration'
);
comment on table sim.loyalty_settings is 'The loyalty configuration version in force (one row). Changed only with ops.set_loyalty_config (SQL editor, actor and reason, recorded).';
insert into sim.loyalty_settings (config_version) values ('loyalty-v0');

-- Emergency controls: separate from ordinary limits, all off.
create table sim.loyalty_emergency (
  id                    boolean primary key default true check (id),
  issuance_held         boolean not null default false,
  aggregate_daily_points integer check (aggregate_daily_points > 0),
  creator_daily_points  integer check (creator_daily_points > 0),
  action                text not null default 'hold' check (action in ('hold', 'decline')),
  updated_at            timestamptz not null default pg_catalog.now(),
  updated_by            text not null default 'migration'
);
comment on table sim.loyalty_emergency is 'Loyalty emergency controls (founder direction 7.7), apart from ordinary limits: hold every new award for review, a platform-wide and a per-creator daily ceiling of loyalty points, and whether an award past a ceiling is held (default) or declined. Off by default. Changed only with ops.set_loyalty_emergency (recorded).';
insert into sim.loyalty_emergency (id) values (true);

create table sim.loyalty_control_events (
  id         bigint generated always as identity primary key,
  setting    text not null check (setting in ('config_version', 'emergency')),
  value      jsonb not null,
  actor      text not null check (actor ~ '^[a-z][a-z0-9._-]{1,39}$'),
  reason     text not null check (char_length(reason) between 3 and 300),
  changed_at timestamptz not null default pg_catalog.now()
);
comment on table sim.loyalty_control_events is 'Every change of the loyalty configuration in force or the emergency controls: what, who, why, when. Append-only.';
create trigger loyalty_control_events_append_only before update or delete on sim.loyalty_control_events
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

-- ---------------------------------------------------------------------------
-- 3. Awards, the ledger and review signals.

create table sim.loyalty_awards (
  id                bigint generated always as identity primary key,
  member_id         uuid not null references auth.users (id) on delete cascade,
  canonical_post_id uuid not null,
  post_id           uuid not null,
  creator_id        uuid references auth.users (id) on delete set null,
  qualified_at      timestamptz not null,
  outcome           text not null check (outcome in ('issued', 'pending_review', 'not_awarded')),
  reason            text check (reason is null or reason ~ '^[a-z_]{3,40}$'),
  base_points       integer not null default 0 check (base_points >= 0),
  bonus_points      integer not null default 0 check (bonus_points >= 0),
  bonus_slot        boolean not null default false,
  boost_status      text check (boost_status in ('building', 'introductory', 'boosted')),
  config_version    text not null references sim.loyalty_configs (version),
  hold_reasons      text[] not null default '{}',
  detail            jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default pg_catalog.now(),
  constraint loyalty_awards_one_per_post unique (member_id, canonical_post_id),
  constraint loyalty_awards_not_own check (creator_id is null or member_id <> creator_id),
  constraint loyalty_awards_outcome check (
    (outcome = 'issued' and reason is null and base_points + bonus_points > 0)
    or (outcome = 'pending_review' and reason = 'pending_review' and base_points + bonus_points > 0)
    or (outcome = 'not_awarded' and reason is not null and reason <> 'pending_review' and base_points = 0 and bonus_points = 0 and not bonus_slot))
);
comment on table sim.loyalty_awards is 'One loyalty award decision per member and canonical post, ever (unique): issued, held for review or not awarded (with the reason, so a refused award is never granted later). Recorded at the time of the server-confirmed qualified view. Append-only; deleted with the member''s account. hold_reasons is for the founder''s review only, never shown to the member.';
create index loyalty_awards_by_member on sim.loyalty_awards (member_id, qualified_at desc);
create index loyalty_awards_by_creator on sim.loyalty_awards (creator_id, qualified_at);
create index loyalty_awards_by_time on sim.loyalty_awards (qualified_at);
create index loyalty_awards_by_post on sim.loyalty_awards (canonical_post_id);
create index loyalty_awards_by_qualified_post on sim.loyalty_awards (post_id);
create trigger loyalty_awards_append_only before update or delete on sim.loyalty_awards
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

create table sim.loyalty_ledger (
  id             bigint generated always as identity primary key,
  member_id      uuid not null references auth.users (id) on delete cascade,
  award_id       bigint not null references sim.loyalty_awards (id) on delete cascade,
  component      text not null check (component in ('base', 'bonus')),
  status         text not null check (status in ('recognized', 'pending_review', 'approved', 'rejected', 'reversal')),
  points         integer not null,
  currency       text not null default 'connection_points' check (currency = 'connection_points'),
  config_version text not null references sim.loyalty_configs (version),
  source_key     text not null unique,
  creator_id     uuid references auth.users (id) on delete set null,
  post_id        uuid,
  reverses       bigint references sim.loyalty_ledger (id),
  reason         text check (reason is null or char_length(reason) between 3 and 300),
  created_at     timestamptz not null default pg_catalog.now(),
  constraint loyalty_ledger_shape check (
    (reverses is null and status in ('recognized', 'pending_review') and points > 0)
    or (reverses is not null and status = 'approved' and points = 0)
    or (reverses is not null and status in ('rejected', 'reversal') and points < 0)
    or (reverses is not null and status = 'recognized' and points > 0))
);
comment on table sim.loyalty_ledger is 'Loyalty Connection Points (the same currency as every other CP), append-only, in the existing ledger pattern: base and bonus are separate issuance entries; review decisions, reversals and restorations are new rows that name the entry they act on; source_key makes each happen once. Simulated: no monetary value, not redeemable. Separate from the legacy gam2-v1 ledger (sim.points_ledger), which is never written or changed here.';
create index loyalty_ledger_by_member on sim.loyalty_ledger (member_id, id desc);
create index loyalty_ledger_by_award on sim.loyalty_ledger (award_id);
create index loyalty_ledger_by_reverses on sim.loyalty_ledger (reverses) where reverses is not null;
create index loyalty_ledger_pending on sim.loyalty_ledger (status) where status = 'pending_review';
create trigger loyalty_ledger_append_only before update or delete on sim.loyalty_ledger
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

create table sim.loyalty_review_signals (
  id         bigint generated always as identity primary key,
  kind       text not null check (kind in ('near_duplicate', 'fragmented_content', 'coordinated_farming', 'automation', 'account_integrity', 'other')),
  member_id  uuid references auth.users (id) on delete cascade,
  creator_id uuid references auth.users (id) on delete cascade,
  post_id    uuid,
  detail     jsonb not null default '{}'::jsonb,
  source     text not null check (char_length(source) between 3 and 100),
  created_at timestamptz not null default pg_catalog.now(),
  constraint loyalty_review_signals_target check (member_id is not null or creator_id is not null or post_id is not null)
);
comment on table sim.loyalty_review_signals is 'Review-only integrity signals for loyalty awards (near duplicates, fragmented content, coordinated farming, automation, account integrity). An open signal on the member, the creator or the post holds new awards for a person''s review; it never takes points automatically. Written by sim.loyalty_raise_signal (server detectors) or the engine''s near-duplicate hook. Append-only; resolved in sim.loyalty_signal_resolutions.';
create index loyalty_review_signals_member on sim.loyalty_review_signals (member_id) where member_id is not null;
create index loyalty_review_signals_creator on sim.loyalty_review_signals (creator_id) where creator_id is not null;
create index loyalty_review_signals_post on sim.loyalty_review_signals (post_id) where post_id is not null;
create trigger loyalty_review_signals_append_only before update or delete on sim.loyalty_review_signals
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

create table sim.loyalty_signal_resolutions (
  signal_id   bigint primary key references sim.loyalty_review_signals (id) on delete cascade,
  reason      text not null check (char_length(reason) between 3 and 300),
  resolved_by text not null,
  resolved_at timestamptz not null default pg_catalog.now()
);
comment on table sim.loyalty_signal_resolutions is 'The founder''s resolution of a loyalty review signal (it stops holding new awards). Append-only.';
create trigger loyalty_signal_resolutions_append_only before update or delete on sim.loyalty_signal_resolutions
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

do $$
declare
  t text;
begin
  foreach t in array array['sim.loyalty_configs', 'sim.loyalty_settings', 'sim.loyalty_emergency', 'sim.loyalty_control_events',
                           'sim.loyalty_awards', 'sim.loyalty_ledger', 'sim.loyalty_review_signals', 'sim.loyalty_signal_resolutions'] loop
    execute pg_catalog.format('alter table %s enable row level security', t);
    execute pg_catalog.format('revoke all on table %s from public, anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Server steps (none callable by members).

create function sim.loyalty_config_current()
returns sim.loyalty_configs
language sql
stable
security definer
set search_path = ''
as $$
  select c.* from sim.loyalty_configs c
  order by (c.version = (select s.config_version from sim.loyalty_settings s where s.id)) desc, c.created_at desc, c.version desc
  limit 1;
$$;
revoke all on function sim.loyalty_config_current() from public, anon, authenticated;

-- The start of the period of p_days days (from the anchor) that holds p_at.
create function sim.loyalty_period_start(p_anchor timestamptz, p_days integer, p_at timestamptz)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select p_anchor + pg_catalog.make_interval(days => p_days)
         * pg_catalog.floor(extract(epoch from (p_at - p_anchor)) / (p_days * 86400.0))::integer;
$$;
revoke all on function sim.loyalty_period_start(timestamptz, integer, timestamptz) from public, anon, authenticated;

-- A post's content fingerprint: its format, its normalized text and its media.
-- A post with no comparable text and no media is unique.
create function sim.loyalty_content_hash(p_post uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when sim.normalized_text(p.body) = '' and not exists (select 1 from social.post_media m where m.post_id = p.id) then 'post:' || p.id::text
    else pg_catalog.md5(coalesce(p.media_kind, 'text') || ':' || sim.normalized_text(p.body) || ':'
                        || coalesce((select pg_catalog.string_agg(m.upload_id::text, ',' order by m.upload_id) from social.post_media m where m.post_id = p.id), ''))
  end
  from social.posts p where p.id = p_post;
$$;
revoke all on function sim.loyalty_content_hash(uuid) from public, anon, authenticated;

-- The canonical post. Reposts are rows of social.reposts that point to the
-- original, so a qualified view is always of the original. An exact duplicate
-- (same author, same fingerprint, published later) counts as the author's
-- earliest such post, even if that one was later deleted.
create function sim.loyalty_canonical_post(p_post uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select o.id from social.posts p join social.posts o on o.author_id = p.author_id
    where p.id = p_post and o.id <> p.id and (o.created_at < p.created_at or (o.created_at = p.created_at and o.id < p.id))
      and sim.loyalty_content_hash(o.id) = sim.loyalty_content_hash(p.id)
    order by o.created_at, o.id limit 1), p_post);
$$;
revoke all on function sim.loyalty_canonical_post(uuid) from public, anon, authenticated;

-- Near-duplicate detection interface (founder direction 7.4). No detector in
-- the MVP: it answers null. A future reviewed migration may replace the body
-- with a detector; a non-null answer becomes a near_duplicate review signal
-- and holds the award for review. It never decides eligibility by itself.
create function sim.loyalty_near_duplicate_signal(p_post uuid, p_canonical uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select null::jsonb where p_post is not null and p_canonical is not null;
$$;
revoke all on function sim.loyalty_near_duplicate_signal(uuid, uuid) from public, anon, authenticated;
comment on function sim.loyalty_near_duplicate_signal(uuid, uuid) is 'Interface: near-duplicate detection for a qualified post (answers null: no detector yet). A non-null answer is recorded as a near_duplicate review signal and holds the award.';

-- Records a review signal (server detectors; the founder). Server use only.
create function sim.loyalty_raise_signal(p_kind text, p_member uuid, p_creator uuid, p_post uuid, p_detail jsonb, p_source text)
returns bigint
language sql
security definer
set search_path = ''
as $$
  insert into sim.loyalty_review_signals (kind, member_id, creator_id, post_id, detail, source)
  values (p_kind, p_member, p_creator, p_post, coalesce(p_detail, '{}'::jsonb), p_source)
  returning id;
$$;
revoke all on function sim.loyalty_raise_signal(text, uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;

-- A ledger entry's current state: its latest decision row, else its own status.
create function sim.loyalty_entry_state(p_entry bigint)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce((select l.status from sim.loyalty_ledger l where l.reverses = p_entry order by l.id desc limit 1),
                  (select l.status from sim.loyalty_ledger l where l.id = p_entry));
$$;
revoke all on function sim.loyalty_entry_state(bigint) from public, anon, authenticated;

-- An award's current state for the member: issued, pending_review, rejected, reversed or not_awarded.
create function sim.loyalty_award_state(p_award bigint)
returns text
language sql
stable
set search_path = ''
as $$
  with e as (select sim.loyalty_entry_state(l.id) as s from sim.loyalty_ledger l where l.award_id = p_award and l.reverses is null)
  select case
    when (select a.outcome from sim.loyalty_awards a where a.id = p_award) = 'not_awarded' then 'not_awarded'
    when exists (select 1 from e where e.s = 'pending_review') then 'pending_review'
    when exists (select 1 from e where e.s = 'rejected') then 'rejected'
    when exists (select 1 from e) and not exists (select 1 from e where e.s in ('recognized', 'approved')) then 'reversed'
    else 'issued' end;
$$;
revoke all on function sim.loyalty_award_state(bigint) from public, anon, authenticated;

-- A member's loyalty points: available (confirmed), pending review, and base and bonus confirmed.
create function sim.loyalty_points(p_member uuid, out available bigint, out pending bigint, out base bigint, out bonus bigint)
language sql
stable
set search_path = ''
as $$
  with l as (
    select x.points, x.component,
           x.reverses is null and x.status = 'pending_review' and sim.loyalty_entry_state(x.id) = 'pending_review' as is_pending
    from sim.loyalty_ledger x where x.member_id = p_member)
  select coalesce(sum(points) filter (where not is_pending), 0)::bigint,
         coalesce(sum(points) filter (where is_pending), 0)::bigint,
         coalesce(sum(points) filter (where not is_pending and component = 'base'), 0)::bigint,
         coalesce(sum(points) filter (where not is_pending and component = 'bonus'), 0)::bigint
  from l;
$$;
revoke all on function sim.loyalty_points(uuid) from public, anon, authenticated;

-- Whether a Clique removal was for safety (never costs a slot): a block either
-- way, a report by the member about the creator, or the creator suspended.
create function sim.loyalty_safety_removal(p_member uuid, p_creator uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from social.blocks b
                 where (b.blocker_id = p_member and b.blocked_id = p_creator) or (b.blocker_id = p_creator and b.blocked_id = p_member))
      or exists (select 1 from ops.content_reports r where r.reporter_id = p_member and r.target_owner_id = p_creator)
      or exists (select 1 from ops.enforcements e
                 where e.member_id = p_creator and e.level = 'suspension'
                   and e.starts_at <= pg_catalog.now() and (e.ends_at is null or e.ends_at > pg_catalog.now()));
$$;
revoke all on function sim.loyalty_safety_removal(uuid, uuid) from public, anon, authenticated;

-- The member's earning slot for a creator at a time. At most
-- max_earning_creators Clique creators earn (the earliest added); each
-- ordinary removal in the last replacement_cooldown_hours keeps one slot
-- cooling (Next available Clique slot). Safety removals never cool a slot.
create function sim.loyalty_slot(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_added timestamptz;
  v_rank integer;
  v_cooling timestamptz[];
  v_capacity integer;
  v_next timestamptz;
  v_cool interval := pg_catalog.make_interval(hours => p_cfg.replacement_cooldown_hours);
begin
  select x.added_at, x.rk into v_added, v_rank
  from (select m.creator_id, m.added_at, pg_catalog.row_number() over (order by m.added_at, m.id) as rk
        from social.clique_members m
        where m.fan_id = p_member and m.added_at <= p_at and (m.removed_at is null or m.removed_at > p_at)) x
  where x.creator_id = p_creator
  order by x.added_at desc limit 1;
  if v_added is null then
    return pg_catalog.jsonb_build_object('in_clique', false, 'earning', false, 'reason', 'not_in_clique');
  end if;
  v_cooling := array(select m.removed_at from social.clique_members m
                     where p_cfg.replacement_cooldown_hours > 0 and m.fan_id = p_member
                       and m.removed_at > p_at - v_cool and m.removed_at <= p_at
                       and m.removal_reason <> 'blocked' and not sim.loyalty_safety_removal(p_member, m.creator_id)
                     order by m.removed_at);
  v_capacity := greatest(0, p_cfg.max_earning_creators - pg_catalog.cardinality(v_cooling));
  if v_rank <= v_capacity then
    return pg_catalog.jsonb_build_object('in_clique', true, 'earning', true, 'added_at', v_added, 'rank', v_rank,
                                         'slots', p_cfg.max_earning_creators, 'cooling', pg_catalog.cardinality(v_cooling));
  end if;
  if v_rank > p_cfg.max_earning_creators then
    return pg_catalog.jsonb_build_object('in_clique', true, 'earning', false, 'reason', 'beyond_clique_limit', 'added_at', v_added,
                                         'rank', v_rank, 'slots', p_cfg.max_earning_creators, 'cooling', pg_catalog.cardinality(v_cooling));
  end if;
  -- The slot this membership waits for frees when enough cooling removals have expired.
  v_next := v_cooling[v_rank - v_capacity] + v_cool;
  return pg_catalog.jsonb_build_object('in_clique', true, 'earning', false, 'reason', 'clique_slot_cooling', 'added_at', v_added,
                                       'rank', v_rank, 'slots', p_cfg.max_earning_creators, 'cooling', pg_catalog.cardinality(v_cooling),
                                       'next_slot_at', v_next);
end;
$$;
revoke all on function sim.loyalty_slot(sim.loyalty_configs, uuid, uuid, timestamptz) from public, anon, authenticated;

-- Relationship progression between one member and one creator at a time,
-- measured against the creator's own cadence (founder direction 7.5, 7.6):
--   * periods of consistency_period_days, from the current Clique membership
--     only (status never transfers and starts again on rejoining);
--   * a period with no new posts is neutral (creator silence never costs
--     progress); creator_silence_grace_periods only labels a long silence;
--   * otherwise the member is consistent when they enjoyed (a qualified view
--     within the new content window) at least consistency_share of the
--     period's posts, or of the creator's latest consistency_min_latest_posts
--     posts when the period had fewer;
--   * a period that has ended and was consistent adds a credit (a late view
--     within a post's window still counts); a period whose posts' windows have
--     all ended without it is a miss; the current period is shown as
--     progress (eligible posts, enjoyed, needed) and counts once it ends; the first
--     member_absence_grace_periods misses in grace_window_periods cost
--     nothing, each further one removes miss_penalty_credits (decay, never a
--     reset);
--   * introductory benefit at intro_credits, boost at boost_credits.
-- Duplicate posts count once (canonical). Nothing here reads likes, comments,
-- saves, reposts, opens, time spent or streaks.
create function sim.loyalty_progress(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_as_of timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_added timestamptz;
  v_window interval := pg_catalog.make_interval(hours => p_cfg.new_content_window_hours);
  v_len interval := pg_catalog.make_interval(days => p_cfg.consistency_period_days);
  v_times timestamptz[];
  v_enjoyed boolean[];
  v_ps timestamptz;
  v_pe timestamptz;
  v_first timestamptz;
  v_credits integer := 0;
  v_misses timestamptz[] := '{}';
  v_silent integer := 0;
  v_in integer;
  v_target integer;
  v_done integer;
  v_need integer;
  v_more integer;
  v_more_done integer;
  v_cur jsonb := null;
  v_status text;
  v_mult numeric;
  v_next text;
  v_to_next integer;
begin
  select m.added_at into v_added from social.clique_members m
  where m.fan_id = p_member and m.creator_id = p_creator and m.added_at <= p_as_of and (m.removed_at is null or m.removed_at > p_as_of)
  order by m.added_at desc limit 1;
  if v_added is null then
    return pg_catalog.jsonb_build_object('in_clique', false, 'credits', 0, 'status', 'building', 'multiplier', 1,
                                         'next_status', 'introductory', 'credits_to_next', p_cfg.intro_credits,
                                         'period_days', p_cfg.consistency_period_days);
  end if;

  -- The creator's canonical live posts since the member added them, and whether the member enjoyed each in time.
  with g as (
    select p.id, p.created_at, p.deleted_at, sim.loyalty_content_hash(p.id) as h
    from social.posts p where p.author_id = p_creator and p.created_at <= p_as_of
  ), c as (
    select g.*, pg_catalog.first_value(g.id) over (partition by g.h order by g.created_at, g.id) as canon from g
  )
  select coalesce(pg_catalog.array_agg(c.created_at order by c.created_at), '{}'),
         coalesce(pg_catalog.array_agg(exists (
           select 1 from sim.reading_qualifications q join c c2 on c2.id = q.post_id
           where q.member_id = p_member and c2.h = c.h and q.qualified_at <= least(p_as_of, c.created_at + v_window))
           order by c.created_at), '{}')
  into v_times, v_enjoyed
  from c where c.id = c.canon and c.deleted_at is null and c.created_at >= v_added;

  v_first := sim.loyalty_period_start(p_cfg.period_anchor, p_cfg.consistency_period_days, v_added);
  v_ps := v_first;
  while v_ps <= p_as_of loop
    v_pe := v_ps + v_len;
    select count(*)::integer, (count(*) filter (where u.e))::integer into v_in, v_done
    from unnest(v_times, v_enjoyed) as u(t, e) where u.t >= v_ps and u.t < v_pe;
    if v_in = 0 then
      v_silent := v_silent + 1;
      if v_pe > p_as_of then
        v_cur := pg_catalog.jsonb_build_object('eligible_posts', 0, 'enjoyed', 0, 'needed', 0, 'credited', false, 'ends_at', v_pe);
      end if;
    else
      v_silent := 0;
      v_target := v_in;
      if v_in < p_cfg.consistency_min_latest_posts then
        -- A creator who posts little is judged on their latest posts, not on one.
        select count(*)::integer, (count(*) filter (where x.e))::integer into v_more, v_more_done
        from (select u.t, u.e from unnest(v_times, v_enjoyed) as u(t, e) where u.t < v_ps
              order by u.t desc limit p_cfg.consistency_min_latest_posts - v_in) x;
        v_target := v_target + v_more;
        v_done := v_done + v_more_done;
      end if;
      v_need := greatest(1, pg_catalog.ceil(v_target * p_cfg.consistency_share)::integer);
      if v_pe > p_as_of then
        -- The current period: shown as progress; its credit counts once it has ended.
        null;
      elsif v_done >= v_need then
        v_credits := least(p_cfg.max_credits, v_credits + 1);
      elsif v_pe + v_window <= p_as_of then
        v_misses := v_misses || v_ps;
        if (select count(*) from unnest(v_misses) m where m > v_ps - v_len * p_cfg.grace_window_periods)
           > p_cfg.member_absence_grace_periods then
          v_credits := greatest(0, v_credits - p_cfg.miss_penalty_credits);
        end if;
      end if;
      if v_pe > p_as_of then
        v_cur := pg_catalog.jsonb_build_object('eligible_posts', v_target, 'enjoyed', v_done, 'needed', v_need,
                                               'credited', v_done >= v_need, 'ends_at', v_pe);
      end if;
    end if;
    v_ps := v_pe;
  end loop;

  v_status := case when v_credits >= p_cfg.boost_credits then 'boosted'
                   when v_credits >= p_cfg.intro_credits then 'introductory' else 'building' end;
  v_mult := case v_status when 'boosted' then p_cfg.boost_multiplier when 'introductory' then p_cfg.intro_multiplier else 1 end;
  v_next := case v_status when 'building' then 'introductory' when 'introductory' then 'boosted' end;
  v_to_next := case v_status when 'building' then p_cfg.intro_credits - v_credits
                             when 'introductory' then p_cfg.boost_credits - v_credits end;
  return pg_catalog.jsonb_build_object(
    'in_clique', true, 'credits', v_credits, 'status', v_status, 'multiplier', v_mult,
    'next_status', v_next, 'credits_to_next', v_to_next, 'period_days', p_cfg.consistency_period_days,
    'this_period', v_cur,
    'creator_quiet', p_cfg.creator_silence_grace_periods is not null and v_silent > p_cfg.creator_silence_grace_periods,
    'misses_in_window', (select count(*) from unnest(v_misses) m where m > p_as_of - v_len * p_cfg.grace_window_periods));
end;
$$;
revoke all on function sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz) from public, anon, authenticated;

-- Bonus slots a member has used with a creator (or with everyone) in a period.
create function sim.loyalty_bonus_used(p_member uuid, p_creator uuid, p_from timestamptz, p_to timestamptz)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from sim.loyalty_awards a
  where a.member_id = p_member and (p_creator is null or a.creator_id = p_creator) and a.bonus_slot
    and a.outcome <> 'not_awarded' and a.qualified_at >= p_from and a.qualified_at < p_to;
$$;
revoke all on function sim.loyalty_bonus_used(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- What remains of the bonus with a creator in the current bonus period (null: no bonus mechanism or no count).
create function sim.loyalty_bonus_remaining(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_at timestamptz)
returns integer
language sql
stable
set search_path = ''
as $$
  with b as (select sim.loyalty_period_start(p_cfg.period_anchor, p_cfg.bonus_period_days, p_at) as s)
  select case p_cfg.bonus_mechanism
    when 'boosted_allocation' then greatest(0, p_cfg.boost_allocation_posts
                                   - sim.loyalty_bonus_used(p_member, p_creator, b.s, b.s + pg_catalog.make_interval(days => p_cfg.bonus_period_days)))
    when 'diminishing_rate' then greatest(0, pg_catalog.cardinality(p_cfg.diminishing_rates)
                                   - sim.loyalty_bonus_used(p_member, p_creator, b.s, b.s + pg_catalog.make_interval(days => p_cfg.bonus_period_days)))
    when 'periodic_consistency' then greatest(0, 1
                                   - sim.loyalty_bonus_used(p_member, p_creator, b.s, b.s + pg_catalog.make_interval(days => p_cfg.bonus_period_days)))
  end
  from b;
$$;
revoke all on function sim.loyalty_bonus_remaining(sim.loyalty_configs, uuid, uuid, timestamptz) from public, anon, authenticated;

-- Member-facing explanation keys, in the founder's terminology (section 1):
-- the app owns the words; these keys never name an integrity signal.
create function sim.loyalty_explanation(p_reason text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_reason
    when 'own_post' then 'own_posts_do_not_earn'
    when 'already_counted' then 'already_earned_for_this_post'
    when 'not_in_clique' then 'add_creator_to_clique_to_earn'
    when 'clique_slot_cooling' then 'next_available_clique_slot'
    when 'beyond_clique_limit' then 'clique_earning_limit_reached'
    when 'creator_unavailable' then 'creator_not_available'
    when 'not_new_content' then 'only_new_posts_are_eligible'
    when 'posted_before_clique' then 'posted_before_creator_joined_clique'
    when 'base_limit_reached' then 'points_limit_reached'
    when 'ordinary_limit' then 'points_limit_reached'
    when 'emergency_limit' then 'points_temporarily_unavailable'
    when 'rewards_paused' then 'points_paused'
    when 'not_available' then 'points_not_available'
    when 'policies_outstanding' then 'accept_updated_terms_to_earn'
    when 'not_qualified' then 'keep_enjoying_to_earn'
    when 'pending_review' then 'points_pending_review'
    when 'rejected' then 'points_not_confirmed'
    when 'reversed' then 'points_reversed'
    else 'not_eligible' end;
$$;
revoke all on function sim.loyalty_explanation(text) from public, anon, authenticated;

-- A refusal: nothing recorded (the switch is off, rewards are paused, terms
-- outstanding, no qualified view, or the post already counted as another).
create function sim.loyalty_refusal(p_post uuid, p_reason text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'post', p_post, 'status', 'refused', 'awarded', false, 'pending', false, 'recorded', false,
    'base', 0, 'bonus', 0, 'total', 0, 'pending_points', 0,
    'reason', p_reason, 'explanation_key', sim.loyalty_explanation(p_reason),
    'simulated', true, 'replayed', false);
$$;
revoke all on function sim.loyalty_refusal(uuid, text) from public, anon, authenticated;

-- The answer for a recorded award, with its current state.
create function sim.loyalty_award_answer(p_award sim.loyalty_awards, p_replayed boolean)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select sim.loyalty_award_state(p_award.id) as state)
  select p_award.detail || pg_catalog.jsonb_build_object(
    'award', p_award.id, 'post', p_award.post_id, 'canonical_post', p_award.canonical_post_id,
    'status', s.state, 'awarded', s.state = 'issued', 'pending', s.state = 'pending_review', 'recorded', true,
    'base', case when s.state = 'issued' then p_award.base_points else 0 end,
    'bonus', case when s.state = 'issued' then p_award.bonus_points else 0 end,
    'total', case when s.state = 'issued' then p_award.base_points + p_award.bonus_points else 0 end,
    'pending_points', case when s.state = 'pending_review' then p_award.base_points + p_award.bonus_points else 0 end,
    'reason', case when s.state in ('issued', 'not_awarded') then p_award.reason
                   when s.state = 'pending_review' then 'pending_review' else s.state end,
    'explanation_key', case
      when s.state = 'issued' and p_award.bonus_points > 0 then 'earned_with_points_boost'
      when s.state = 'issued' and p_award.detail #>> '{boost,bonus_state}' = 'used_up' then 'bonus_used_up_still_earning_base'
      when s.state = 'issued' then 'earned_base_points'
      when s.state = 'not_awarded' then sim.loyalty_explanation(p_award.reason)
      else sim.loyalty_explanation(case when s.state = 'pending_review' then 'pending_review' else s.state end) end,
    'config_version', p_award.config_version,
    'config_approved', (select c.approved from sim.loyalty_configs c where c.version = p_award.config_version),
    'simulated', true, 'replayed', p_replayed)
  from s;
$$;
revoke all on function sim.loyalty_award_answer(sim.loyalty_awards, boolean) from public, anon, authenticated;

-- The award path. Server use only (the member function and the qualification trigger call it).
create function sim.loyalty_award(p_member uuid, p_post uuid)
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
  v_reason text;
  v_outcome text;
  v_status text := null;
  v_mult numeric := 1;
  v_base integer := 0;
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
  select * into v_em from sim.loyalty_emergency e where e.id;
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
    v_base := v_cfg.base_points;
    v_prog := sim.loyalty_progress(v_cfg, p_member, v_creator, v_q.qualified_at);
    v_status := v_prog ->> 'status';
    v_mult := (v_prog ->> 'multiplier')::numeric;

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

  if v_reason is null then
    -- Review holds (a hold pauses; it never takes anything). Never a high volume of legitimate viewing on its own.
    if exists (select 1 from sim.integrity_flags f
               where f.member_id = p_member and f.kind = any (v_cfg.hold_flag_kinds)
                 and f.created_at > v_q.qualified_at - pg_catalog.make_interval(days => v_cfg.hold_flag_lookback_days)) then
      v_holds := v_holds || 'integrity_flag'::text;
    end if;
    if exists (select 1 from sim.loyalty_review_signals s
               where (s.member_id = p_member or s.creator_id = v_creator or s.post_id in (p_post, v_canon))
                 and not exists (select 1 from sim.loyalty_signal_resolutions r where r.signal_id = s.id)) then
      v_holds := v_holds || 'review_signal'::text;
    end if;
    v_near := sim.loyalty_near_duplicate_signal(p_post, v_canon);
    if v_near is not null then
      perform sim.loyalty_raise_signal('near_duplicate', null, v_creator, p_post, v_near, 'near_duplicate_hook');
      v_holds := v_holds || 'near_duplicate'::text;
    end if;
    -- Emergency controls (separate from ordinary limits).
    if v_em.issuance_held then
      v_holds := v_holds || 'emergency_hold'::text;
    end if;
    if v_em.aggregate_daily_points is not null or v_em.creator_daily_points is not null then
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
        if v_em.action = 'decline' then
          v_reason := 'emergency_limit';
        else
          v_holds := v_holds || 'emergency_limit'::text;
        end if;
      end if;
    end if;
    if v_base + v_bonus = 0 and v_reason is null then
      -- A configuration with zero base points and no bonus: recorded, nothing to issue.
      v_reason := 'base_limit_reached';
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
                                  - case when v_bonus_slot then 1 else 0 end) end,
    'progress', v_prog,
    'next_slot_at', v_slot -> 'next_slot_at');

  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason,
                                  base_points, bonus_points, bonus_slot, boost_status, config_version, hold_reasons, detail)
  values (p_member, v_canon, p_post, v_creator, v_q.qualified_at, v_outcome,
          case when v_outcome = 'pending_review' then 'pending_review' else v_reason end,
          v_base, v_bonus, v_bonus_slot, v_status, v_cfg.version, v_holds, v_detail)
  returning * into v_award;

  if v_outcome <> 'not_awarded' then
    if v_base > 0 then
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id)
      values (p_member, v_award.id, 'base', case when v_outcome = 'pending_review' then 'pending_review' else 'recognized' end,
              v_base, v_cfg.version, 'loyalty:' || v_award.id || ':base', v_creator, v_canon);
    end if;
    if v_bonus > 0 then
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id)
      values (p_member, v_award.id, 'bonus', case when v_outcome = 'pending_review' then 'pending_review' else 'recognized' end,
              v_bonus, v_cfg.version, 'loyalty:' || v_award.id || ':bonus', v_creator, v_canon);
    end if;
  end if;
  return sim.loyalty_award_answer(v_award, false);
end;
$$;
revoke all on function sim.loyalty_award(uuid, uuid) from public, anon, authenticated;
comment on function sim.loyalty_award(uuid, uuid) is 'SP-MVP-EXT-001 C2: awards loyalty points for one server-confirmed qualified view (stream C) once per member and canonical post, under the configuration in force. Refuses (records nothing) while clique_loyalty is off, rewards are paused or terms are outstanding. Never reads intel, taxonomy or focus.';

-- Reverses every confirmed entry of an award (a confirmed fraud finding, a hidden post), once per state.
create function sim.loyalty_reverse_award(p_award bigint, p_reason text, p_key text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in select l.* from sim.loyalty_ledger l where l.award_id = p_award and l.reverses is null order by l.id loop
    if sim.loyalty_entry_state(r.id) in ('recognized', 'approved') then
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, reverses, reason)
      values (r.member_id, r.award_id, r.component, 'reversal', -r.points, r.config_version,
              p_key || ':' || r.id || ':' || (select count(*) from sim.loyalty_ledger x where x.reverses = r.id), r.creator_id, r.post_id, r.id, p_reason);
      n := n + 1;
    elsif sim.loyalty_entry_state(r.id) = 'pending_review' then
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, reverses, reason)
      values (r.member_id, r.award_id, r.component, 'rejected', -r.points, r.config_version,
              p_key || ':' || r.id || ':' || (select count(*) from sim.loyalty_ledger x where x.reverses = r.id), r.creator_id, r.post_id, r.id, p_reason);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;
revoke all on function sim.loyalty_reverse_award(bigint, text, text) from public, anon, authenticated;

-- A hidden post reverses its loyalty awards for every member; unhiding restores what hiding reversed.
create function sim.loyalty_post_hidden()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  if old.hidden_at is null and new.hidden_at is not null then
    for r in select a.id from sim.loyalty_awards a where a.canonical_post_id = new.id or a.post_id = new.id loop
      perform sim.loyalty_reverse_award(r.id, 'The post was hidden by moderation.', 'loyalty:hidden');
    end loop;
  elsif old.hidden_at is not null and new.hidden_at is null then
    for r in
      select l.* from sim.loyalty_ledger l join sim.loyalty_awards a on a.id = l.award_id
      where (a.canonical_post_id = new.id or a.post_id = new.id) and l.status = 'reversal' and l.source_key like 'loyalty:hidden:%'
        and sim.loyalty_entry_state(l.reverses) = 'reversal'
        and l.id = (select max(x.id) from sim.loyalty_ledger x where x.reverses = l.reverses)
    loop
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, reverses, reason)
      values (r.member_id, r.award_id, r.component, 'recognized', -r.points, r.config_version, 'loyalty:restored:' || r.id,
              r.creator_id, r.post_id, r.reverses, 'The post was restored.')
      on conflict (source_key) do nothing;
    end loop;
  end if;
  return null;
end;
$$;
revoke all on function sim.loyalty_post_hidden() from public, anon, authenticated;
create trigger loyalty_post_hidden after update of hidden_at on social.posts
for each row when (old.hidden_at is distinct from new.hidden_at) execute function sim.loyalty_post_hidden();

-- The award path from a stream C qualification: immediately, server side, only while the switch is on.
-- It never changes the qualification or what the reading or video functions answer.
create function sim.loyalty_on_qualification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if ops.feature_on('clique_loyalty') then
    begin
      perform sim.loyalty_award(new.member_id, new.post_id);
    exception when others then
      -- Never let the loyalty engine change what a qualification does; the member can ask again (app_loyalty_award).
      null;
    end;
  end if;
  return null;
end;
$$;
revoke all on function sim.loyalty_on_qualification() from public, anon, authenticated;
create trigger reading_qualifications_loyalty after insert on sim.reading_qualifications
for each row execute function sim.loyalty_on_qualification();

-- ---------------------------------------------------------------------------
-- 5. Controls (SQL editor only: owner, actor and reason, recorded).

create function ops.set_loyalty_config(p_version text, p_actor text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from sim.loyalty_configs c where c.version = p_version) then
    raise exception 'unknown loyalty configuration version %', p_version using errcode = 'P0001';
  end if;
  insert into sim.loyalty_control_events (setting, value, actor, reason)
  values ('config_version', pg_catalog.to_jsonb(p_version), p_actor, pg_catalog.btrim(coalesce(p_reason, '')));
  update sim.loyalty_settings set config_version = p_version, updated_at = pg_catalog.now(), updated_by = p_actor where id;
end;
$$;
revoke all on function ops.set_loyalty_config(text, text, text) from public, anon, authenticated;
comment on function ops.set_loyalty_config(text, text, text) is 'SQL editor only: puts a loyalty configuration version in force, recorded with the actor and reason in sim.loyalty_control_events.';

create function ops.set_loyalty_emergency(p_actor text, p_reason text, p_issuance_held boolean, p_aggregate_daily_points integer,
                                          p_creator_daily_points integer, p_action text default 'hold')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_issuance_held is null or p_action is null or p_action not in ('hold', 'decline') then
    raise exception 'invalid emergency setting' using errcode = 'P0001';
  end if;
  insert into sim.loyalty_control_events (setting, value, actor, reason)
  values ('emergency', pg_catalog.jsonb_build_object('issuance_held', p_issuance_held, 'aggregate_daily_points', p_aggregate_daily_points,
                                                     'creator_daily_points', p_creator_daily_points, 'action', p_action),
          p_actor, pg_catalog.btrim(coalesce(p_reason, '')));
  update sim.loyalty_emergency set issuance_held = p_issuance_held, aggregate_daily_points = p_aggregate_daily_points,
         creator_daily_points = p_creator_daily_points, action = p_action, updated_at = pg_catalog.now(), updated_by = p_actor
  where id;
end;
$$;
revoke all on function ops.set_loyalty_emergency(text, text, boolean, integer, integer, text) from public, anon, authenticated;
comment on function ops.set_loyalty_emergency(text, text, boolean, integer, integer, text) is 'SQL editor only: the loyalty emergency controls (hold every new award; platform-wide and per-creator daily ceilings, null for none; hold or decline past them), recorded with the actor and reason.';

-- ---------------------------------------------------------------------------
-- 6. Member functions (refused or empty while the switch is off; own data only).

create function public.app_loyalty_award(p_post uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('clique_loyalty') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if p_post is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return sim.loyalty_award(v_uid, p_post);
end;
$$;
comment on function public.app_loyalty_award(uuid) is 'SP-MVP-EXT-001 C2 (foundations, switch clique_loyalty, off): the member''s loyalty award for a post they viewed (a server-confirmed qualified view), made once and answered again on every call: base, bonus and total points, boost status and progress, or the reason and an explanation key when nothing was awarded (pending review is reported as pending). Refused while the switch is off.';

create function public.app_loyalty_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_cfg sim.loyalty_configs;
  v_pts record;
  v_now timestamptz := pg_catalog.now();
begin
  if not ops.feature_on('clique_loyalty') then
    return pg_catalog.jsonb_build_object('available', false);
  end if;
  v_cfg := sim.loyalty_config_current();
  select * into v_pts from sim.loyalty_points(v_uid);
  return pg_catalog.jsonb_build_object(
    'available', true,
    'simulated', true,
    'redeemable', false,
    'rewards_paused', coalesce((select r.paused from sim.reward_settings r where r.id), false),
    'config_version', v_cfg.version,
    'config_approved', v_cfg.approved,
    'points', pg_catalog.jsonb_build_object('available', v_pts.available, 'pending', v_pts.pending, 'base', v_pts.base, 'bonus', v_pts.bonus),
    'earning', pg_catalog.jsonb_build_object(
      'base_points', v_cfg.base_points, 'base_capped', v_cfg.base_cap_enabled, 'bonus_mechanism', v_cfg.bonus_mechanism,
      'intro_multiplier', v_cfg.intro_multiplier, 'boost_multiplier', v_cfg.boost_multiplier,
      'boost_allocation_posts', v_cfg.boost_allocation_posts, 'bonus_period_days', v_cfg.bonus_period_days,
      'new_content_window_hours', v_cfg.new_content_window_hours, 'max_earning_creators', v_cfg.max_earning_creators,
      'ordinary_limits', v_cfg.ordinary_limits_enabled),
    'creators', coalesce((
      select pg_catalog.jsonb_agg(x.j order by x.added_at) from (
        select m.added_at, pg_catalog.jsonb_build_object(
          'creator', m.creator_id, 'username', v.username, 'display_name', v.display_name,
          'slot', sim.loyalty_slot(v_cfg, v_uid, m.creator_id, v_now),
          'progress', sim.loyalty_progress(v_cfg, v_uid, m.creator_id, v_now),
          'bonus_remaining', sim.loyalty_bonus_remaining(v_cfg, v_uid, m.creator_id, v_now)) as j
        from social.clique_members m join social.visible_members v on v.id = m.creator_id
        where m.fan_id = v_uid and m.removed_at is null) x), '[]'::jsonb));
end;
$$;
comment on function public.app_loyalty_summary() is 'SP-MVP-EXT-001 C2 (foundations, switch clique_loyalty, off): the member''s own loyalty account: available and pending points (base and bonus, simulated, not redeemable), how earning works under the configuration in force (approved or not), and for each Clique creator the earning slot, boost status and progress, and bonus remaining. {available: false} while the switch is off.';

create function public.app_loyalty_activity(p_before bigint default null, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not ops.feature_on('clique_loyalty') then
    return '[]'::jsonb;
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'id', l.id, 'at', l.created_at, 'award', l.award_id, 'component', l.component, 'kind', l.status,
             'state', case when l.reverses is null then sim.loyalty_entry_state(l.id) end,
             'points', l.points, 'post', l.post_id, 'creator', l.creator_id,
             'creator_username', (select v.username from social.visible_members v where v.id = l.creator_id),
             'explanation_key', case l.status when 'reversal' then 'points_reversed' when 'rejected' then 'points_not_confirmed'
                                              when 'approved' then 'points_confirmed'
                                              else case when l.reverses is not null then 'points_restored'
                                                        when sim.loyalty_entry_state(l.id) = 'pending_review' then 'points_pending_review'
                                                        when l.component = 'bonus' then 'points_boost' else 'base_points' end end)
           order by l.id desc)
    from (select * from sim.loyalty_ledger x where x.member_id = v_uid and (p_before is null or x.id < p_before)
          order by x.id desc limit p_limit) l), '[]'::jsonb);
end;
$$;
comment on function public.app_loyalty_activity(bigint, integer) is 'SP-MVP-EXT-001 C2 (foundations, switch clique_loyalty, off): the member''s own Points activity for the loyalty engine, newest first (base and bonus entries, pending, confirmed, reversed and restored), at most 200 per page. Empty while the switch is off.';

-- ---------------------------------------------------------------------------
-- 7. Founder functions (review, reversal, signals, overview).

create function public.app_founder_loyalty_decide(p_award bigint, p_approve boolean, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  r record;
  n integer := 0;
begin
  if p_approve is null or char_length(v_reason) not between 3 and 300 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  for r in select l.* from sim.loyalty_ledger l where l.award_id = p_award and l.reverses is null order by l.id loop
    if sim.loyalty_entry_state(r.id) = 'pending_review' then
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, reverses, reason)
      values (r.member_id, r.award_id, r.component, case when p_approve then 'approved' else 'rejected' end,
              case when p_approve then 0 else -r.points end, r.config_version, 'loyalty:review:' || r.id, r.creator_id, r.post_id, r.id, v_reason);
      n := n + 1;
    end if;
  end loop;
  if n = 0 then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return pg_catalog.jsonb_build_object('award', p_award, 'state', sim.loyalty_award_state(p_award), 'decided_by', v_uid);
end;
$$;
comment on function public.app_founder_loyalty_decide(bigint, boolean, text) is 'Founder (SP-MVP-EXT-001 C2): confirms or declines a loyalty award held for review, with a reason (3 to 300 characters). Recorded as ledger rows; declining takes back the pending points.';

create function public.app_founder_loyalty_reverse(p_award bigint, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  n integer;
begin
  if char_length(v_reason) not between 3 and 300 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  n := sim.loyalty_reverse_award(p_award, v_reason, 'loyalty:reverse');
  if n = 0 then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  return pg_catalog.jsonb_build_object('award', p_award, 'state', sim.loyalty_award_state(p_award), 'entries', n, 'decided_by', v_uid);
end;
$$;
comment on function public.app_founder_loyalty_reverse(bigint, text) is 'Founder (SP-MVP-EXT-001 C2): reverses a loyalty award after a confirmed integrity finding, with a reason. New reversal rows (pending entries are declined); nothing is edited or removed.';

create function public.app_founder_loyalty_signal(p_kind text, p_member uuid, p_creator uuid, p_post uuid, p_note text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_note text := pg_catalog.btrim(coalesce(p_note, ''));
begin
  if char_length(v_note) not between 3 and 300 or (p_member is null and p_creator is null and p_post is null)
     or p_kind not in ('near_duplicate', 'fragmented_content', 'coordinated_farming', 'automation', 'account_integrity', 'other') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return sim.loyalty_raise_signal(p_kind, p_member, p_creator, p_post, pg_catalog.jsonb_build_object('note', v_note), 'founder:' || v_uid::text);
end;
$$;
comment on function public.app_founder_loyalty_signal(text, uuid, uuid, uuid, text) is 'Founder (SP-MVP-EXT-001 C2): records a review-only loyalty signal on a member, creator or post; new awards that touch it are held for review until it is resolved. Never takes points by itself.';

create function public.app_founder_loyalty_resolve_signal(p_signal bigint, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if char_length(v_reason) not between 3 and 300 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if not exists (select 1 from sim.loyalty_review_signals s where s.id = p_signal) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into sim.loyalty_signal_resolutions (signal_id, reason, resolved_by) values (p_signal, v_reason, 'founder:' || v_uid::text)
  on conflict (signal_id) do nothing;
end;
$$;
comment on function public.app_founder_loyalty_resolve_signal(bigint, text) is 'Founder (SP-MVP-EXT-001 C2): resolves a loyalty review signal with a reason; it stops holding new awards. Held awards are decided separately.';

create function public.app_founder_loyalty_overview(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  v_from timestamptz := coalesce(p_from, pg_catalog.now() - interval '30 days');
  v_to timestamptz := coalesce(p_to, pg_catalog.clock_timestamp());
  v_cfg sim.loyalty_configs := sim.loyalty_config_current();
begin
  perform v_uid;
  if v_to <= v_from then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return pg_catalog.jsonb_build_object(
    'switch_on', ops.feature_on('clique_loyalty'),
    'rewards_paused', coalesce((select r.paused from sim.reward_settings r where r.id), false),
    'config', pg_catalog.to_jsonb(v_cfg),
    'emergency', (select pg_catalog.to_jsonb(e) from sim.loyalty_emergency e where e.id),
    'from', v_from, 'to', v_to,
    'awards', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
                select coalesce(a.reason, a.outcome) as k, count(*) as n from sim.loyalty_awards a
                where a.qualified_at >= v_from and a.qualified_at < v_to group by 1) x), '{}'::jsonb),
    'issued', (select pg_catalog.jsonb_build_object('base', coalesce(sum(l.points) filter (where l.component = 'base'), 0),
                                                    'bonus', coalesce(sum(l.points) filter (where l.component = 'bonus'), 0),
                                                    'members', count(distinct l.member_id))
               from sim.loyalty_ledger l where l.reverses is null and l.created_at >= v_from and l.created_at < v_to),
    'top_decile_share', (with m as (select a.member_id, sum(a.base_points + a.bonus_points) as p from sim.loyalty_awards a
                                    where a.outcome <> 'not_awarded' and a.qualified_at >= v_from and a.qualified_at < v_to group by 1),
                              r as (select m.p, pg_catalog.ntile(10) over (order by m.p desc) as d from m)
                         select case when sum(r.p) > 0 then pg_catalog.round(sum(r.p) filter (where r.d = 1) / sum(r.p), 3) end from r),
    'max_creator_points', (select max(x.p) from (select sum(a.base_points + a.bonus_points) as p from sim.loyalty_awards a
                                                 where a.outcome <> 'not_awarded' and a.qualified_at >= v_from and a.qualified_at < v_to
                                                 group by a.creator_id) x),
    'pending_review', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                         'award', a.id, 'member', a.member_id, 'creator', a.creator_id, 'post', a.post_id, 'at', a.qualified_at,
                         'base', a.base_points, 'bonus', a.bonus_points, 'hold_reasons', a.hold_reasons) order by a.id)
                       from sim.loyalty_awards a where a.outcome = 'pending_review' and sim.loyalty_award_state(a.id) = 'pending_review'), '[]'::jsonb),
    'open_signals', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                         'signal', s.id, 'kind', s.kind, 'member', s.member_id, 'creator', s.creator_id, 'post', s.post_id, 'at', s.created_at)
                         order by s.id)
                       from sim.loyalty_review_signals s where not exists (select 1 from sim.loyalty_signal_resolutions r where r.signal_id = s.id)), '[]'::jsonb),
    'note', 'Simulated Connection Points: no monetary value, not redeemable. Values are illustrative until the founder approves a configuration.');
end;
$$;
comment on function public.app_founder_loyalty_overview(timestamptz, timestamptz) is 'Founder (SP-MVP-EXT-001 C2): the loyalty engine at a glance: switch, configuration in force (approved or not), emergency controls, awards by outcome and reason, base and bonus issued, issuance concentration, the review queue and open signals (default the last 30 days).';

do $$
declare
  f text;
begin
  foreach f in array array['public.app_loyalty_award(uuid)', 'public.app_loyalty_summary()', 'public.app_loyalty_activity(bigint, integer)',
                           'public.app_founder_loyalty_decide(bigint, boolean, text)', 'public.app_founder_loyalty_reverse(bigint, text)',
                           'public.app_founder_loyalty_signal(text, uuid, uuid, uuid, text)',
                           'public.app_founder_loyalty_resolve_signal(bigint, text)',
                           'public.app_founder_loyalty_overview(timestamptz, timestamptz)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- public.app_features(): 20270106000000's answer plus clique_loyalty (the last
-- definition names every SP-MVP-EXT-001 switch).

create or replace function public.app_features()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return pg_catalog.jsonb_build_object(
    'ads', ops.feature_on('ads'),
    'sharing', ops.feature_on('sharing'),
    'video_posts', ops.feature_on('video_posts'),
    'video_playback', ops.feature_on('video_playback'),
    'progression', ops.feature_on('progression'),
    'profile_reposts', ops.feature_on('profile_reposts'),
    'follow_lists_public', ops.feature_on('follow_lists_public'),
    'focus_areas', ops.feature_on('focus_areas'),
    'creator_profiles', ops.feature_on('creator_profiles'),
    'content_classification', ops.feature_on('content_classification'),
    'reading_sessions', ops.feature_on('reading_sessions'),
    'clique_loyalty', ops.feature_on('clique_loyalty'),
    'photos', coalesce((select m.photos_enabled from ops.media_settings m where m.id), false),
    'rewards', not coalesce((select r.paused from sim.reward_settings r limit 1), false));
end;
$$;
revoke all on function public.app_features() from public, anon;
grant execute on function public.app_features() to authenticated;
