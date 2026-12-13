-- SP-PRODUCT-003 v3.1 Package B (Staging): the isolated progressive rewards SHADOW engine. Founder authorization of
-- Dec 12, 2026 ("development of the revised product packages and isolated shadow simulation infrastructure on
-- Staging"). Held from member Production (supabase/members-held-migrations.txt) until a separate release approval.
--
-- What it is: a second, independent ledger that records what the proposed pilot economy (v3.1) WOULD have issued for
-- the same real, already validated activity, so the founder can compare it with the live economy. It is read by the
-- founder only. Nothing here changes a live earning rule, a member balance, a live ledger row or an award, and no
-- member ever sees a shadow figure or a money value (the CA$3 per 1,000 CP valuation is a research assumption).
--
--   1. One switch, shadow_engine (off): while off, nothing is computed. It is not in app_features (no member reads it).
--   2. sim.shadow_configs: every economic parameter as data (founder-proposed versions, one active at a time; a version
--      that has been used is immutable). Seeded with pilot-v3.1 (the locked v3.1 parameters), active.
--   3. The engine, sim.shadow_run (founder-started through app_founder_shadow_run; idempotent, append-only):
--        * Views: one entry per VALID live loyalty award (sim.loyalty_awards: issued, or approved after review; plus
--          awards the live engine refused only for a daily or ordinary volume cap, which the proposal does not have).
--          The live engine's own eligibility therefore applies unchanged: Clique membership and its 25 earning
--          creators, new content, never the member's own post, one award per post, integrity, the pause.
--        * Progressive relationship values per viewer and creator pair: active weeks in the live engine's weeks,
--          levels and points from the configuration (New 4, Growing 6, Regular 8, Loyal 10, Champion 15); missed
--          weeks within the grace allowance keep the level, each missed week beyond it drops one level (gradual decay).
--        * The creator earns the configured share (100%) of the viewer's points. On a reaction post (linked in
--          sim.shadow_reaction_links, written by Package C), the creator side is split between the original creator
--          and the reaction contributor (50/50), for the reaction's whole eligible lifetime.
--        * Referral milestones (verified registration 20, friend returns 30, 7-day 50, 30-day 100, 90-day 300; at most
--          500 per referral), from activity of the person who joined; never split, never for an unverified or
--          restricted account or a self-referral. (Sample and synthetic accounts cannot be registered as referrals at
--          all; like the live engine, the shadow engine never treats them differently, founder decisions F10 to F12.
--          The founder's report separates them, in ops.shadow_integrity_report.)
--        * Qualification (2,500 CP available, 30-day account age, 8 active days in 30, verified email, current
--          policies, good standing), recorded once and never repeated.
--   4. Simulated redemption (founder only, research): deducts redeemed points from the shadow balance only; levels and
--      achievements are kept.
--   5. Reconciliation (sim.shadow_reconcile) and integrity reporting; app_founder_shadow_report brings both together
--      with the live economy's figures for the same period, labelled as simulation.
--
-- Rollback: scripts/db/staging-rollback-pkgb-shadow-engine.sql (tested by scripts/db/rollback-pkgb-shadow-engine-test.sh).

-- ---------------------------------------------------------------------------
-- 1. The switch

do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  if not ('shadow_engine' = any (v_list)) then
    v_list := v_list || 'shadow_engine'::text;
  end if;
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;
insert into ops.feature_switches (feature, enabled) values ('shadow_engine', false) on conflict (feature) do nothing;


-- ---------------------------------------------------------------------------
-- 2. The configuration

create table sim.shadow_configs (
  version                  text primary key check (version ~ '^[a-z0-9][a-z0-9.-]{2,40}$'),
  status                   text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  cents_per_1000           numeric(8, 2) not null check (cents_per_1000 > 0 and cents_per_1000 <= 100000),
  min_redemption           integer not null check (min_redemption between 1 and 10000000),
  level_names              text[] not null,
  level_start_weeks        integer[] not null,
  level_points             numeric(6, 1)[] not null,
  creator_share            numeric(4, 3) not null check (creator_share between 0 and 1),
  reaction_original_share  numeric(4, 3) not null check (reaction_original_share between 0 and 1),
  repost_points            numeric(6, 1) not null default 0 check (repost_points >= 0),
  referral_milestones      jsonb not null,
  referral_cap             integer not null check (referral_cap between 0 and 100000),
  qualify_account_age_days integer not null check (qualify_account_age_days between 0 and 3650),
  qualify_active_days      integer not null check (qualify_active_days between 0 and 366),
  qualify_window_days      integer not null check (qualify_window_days between 1 and 366),
  grace_weeks              integer not null check (grace_weeks between 0 and 52),
  counted_reasons          text[] not null default '{}',
  time_zone                text not null,
  week_anchor              timestamptz not null,
  source                   text not null check (pg_catalog.length(source) between 3 and 500),
  created_by               text not null,
  created_at               timestamptz not null default pg_catalog.now(),
  activated_at             timestamptz,
  constraint shadow_configs_levels check (
    pg_catalog.cardinality(level_names) between 1 and 10
    and pg_catalog.cardinality(level_start_weeks) = pg_catalog.cardinality(level_names)
    and pg_catalog.cardinality(level_points) = pg_catalog.cardinality(level_names)
    and level_start_weeks[1] = 1),
  constraint shadow_configs_qualify check (qualify_active_days <= qualify_window_days),
  constraint shadow_configs_reasons check (counted_reasons <@ array['base_limit_reached', 'ordinary_limit', 'emergency_limit']::text[]),
  constraint shadow_configs_milestones check (pg_catalog.jsonb_typeof(referral_milestones) = 'array')
);
create unique index shadow_configs_one_active on sim.shadow_configs ((true)) where status = 'active';
comment on table sim.shadow_configs is 'SP-PRODUCT-003 v3.1 Package B (20270127000000): every parameter of the shadow (proposed pilot) economy, as data. One version is active; a version that produced a shadow entry is immutable. Founder research only: never shown to members.';

-- Levels ascending (start weeks strictly rising, points never falling), names unique, milestones well formed.
create function sim.shadow_config_valid(c sim.shadow_configs)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select (select pg_catalog.bool_and(c.level_start_weeks[i] > c.level_start_weeks[i - 1] and c.level_points[i] >= c.level_points[i - 1])
          from pg_catalog.generate_series(2, pg_catalog.cardinality(c.level_names)) i) is not false
     and (select pg_catalog.bool_and(p > 0) from unnest(c.level_points) p)
     and (select count(distinct n) = pg_catalog.cardinality(c.level_names) from unnest(c.level_names) n)
     and pg_catalog.jsonb_array_length(c.referral_milestones) between 0 and 10
     and (select pg_catalog.bool_and(
                   pg_catalog.jsonb_typeof(m) = 'object'
                   and (m ->> 'key') ~ '^[a-z][a-z0-9_]{2,30}$'
                   and pg_catalog.jsonb_typeof(m -> 'points') = 'number' and (m ->> 'points')::numeric between 1 and 100000
                   and (m ->> 'rule') in ('verified', 'active_days', 'active_after_days')
                   and ((m ->> 'rule') = 'verified' or ((m ->> 'n') ~ '^[0-9]{1,3}$' and (m ->> 'n')::integer >= 1)))
          from pg_catalog.jsonb_array_elements(c.referral_milestones) m) is not false
     and (select count(distinct m ->> 'key') = pg_catalog.jsonb_array_length(c.referral_milestones)
          from pg_catalog.jsonb_array_elements(c.referral_milestones) m)
     and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = c.time_zone);
$$;
revoke all on function sim.shadow_config_valid(sim.shadow_configs) from public, anon, authenticated;

create function sim.shadow_config_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'shadow configurations are kept';
  end if;
  if not sim.shadow_config_valid(new) then
    raise exception 'invalid shadow configuration' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    -- Only the status (and its time) may change, and only forward: draft to active to retired.
    if (to_jsonb(new) - 'status' - 'activated_at') <> (to_jsonb(old) - 'status' - 'activated_at') then
      raise exception 'a shadow configuration is immutable: propose a new version';
    end if;
    if not ((old.status = 'draft' and new.status in ('draft', 'active')) or (old.status = 'active' and new.status in ('active', 'retired'))
            or (old.status = new.status)) then
      raise exception 'a shadow configuration moves only from draft to active to retired';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function sim.shadow_config_guard() from public, anon, authenticated;
create trigger shadow_configs_guard before insert or update or delete on sim.shadow_configs
  for each row execute function sim.shadow_config_guard();

insert into sim.shadow_configs (version, status, cents_per_1000, min_redemption, level_names, level_start_weeks, level_points,
                                creator_share, reaction_original_share, repost_points, referral_milestones, referral_cap,
                                qualify_account_age_days, qualify_active_days, qualify_window_days, grace_weeks, counted_reasons,
                                time_zone, week_anchor, source, created_by, activated_at)
select 'pilot-v3.1', 'active', 300, 2500,
       array['New', 'Growing', 'Regular', 'Loyal', 'Champion'], array[1, 2, 4, 8, 12], array[4, 6, 8, 10, 15]::numeric(6, 1)[],
       1.000, 0.500, 0,
       '[{"key": "verified_registration", "points": 20, "rule": "verified"},
         {"key": "friend_returns", "points": 30, "rule": "active_days", "n": 2},
         {"key": "retention_7d", "points": 50, "rule": "active_after_days", "n": 7},
         {"key": "retention_30d", "points": 100, "rule": "active_after_days", "n": 30},
         {"key": "retention_90d", "points": 300, "rule": "active_after_days", "n": 90}]'::jsonb,
       500, 30, 8, 30,
       coalesce(c.member_absence_grace_periods, 2), array['base_limit_reached', 'ordinary_limit'],
       c.time_zone, c.period_anchor,
       'SP-PRODUCT-003 v3.1 (founder, Dec 12, 2026): CA$3 per 1,000 CP; 2,500 CP minimum redemption; 4/6/8/10/15 by active weeks 1/2/4/8/12; creators 100%; reactions 50/50; reposts 0; referral 20/30/50/100/300, at most 500; 30 days and 8 active days in 30. Grace, weeks and time zone as the live loyalty engine.',
       'migration', pg_catalog.now()
from sim.loyalty_config_current() c;


-- ---------------------------------------------------------------------------
-- 3. The shadow ledger and its state

create table sim.shadow_ledger (
  id             bigint generated always as identity primary key,
  member_id      uuid not null references auth.users (id) on delete cascade,
  kind           text not null check (kind in ('view', 'creator', 'reaction_original', 'referral', 'redemption')),
  points         numeric(12, 1) not null check (points <> 0),
  source_key     text not null unique check (source_key ~ '^shadow:[a-z_]+:[0-9a-z:_-]{1,120}$'),
  config_version text not null references sim.shadow_configs (version),
  award_id       bigint,
  creator_id     uuid,
  post_id        uuid,
  level          smallint,
  week           integer,
  detail         jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default pg_catalog.now(),
  constraint shadow_ledger_sign check ((kind = 'redemption') = (points < 0))
);
create index shadow_ledger_member on sim.shadow_ledger (member_id, created_at);
create index shadow_ledger_award on sim.shadow_ledger (award_id) where award_id is not null;
comment on table sim.shadow_ledger is 'Package B (20270127000000): what the proposed v3.1 economy would have issued, entry by entry, keyed to the live activity it comes from. Simulation only: never a member balance, never paid. Append-only.';

create function sim.shadow_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'the shadow ledger is append-only';
end;
$$;
revoke all on function sim.shadow_append_only() from public, anon, authenticated;
create trigger shadow_ledger_append_only before update or delete on sim.shadow_ledger
  for each row execute function sim.shadow_append_only();

create table sim.shadow_pairs (
  member_id      uuid not null references auth.users (id) on delete cascade,
  creator_id     uuid not null references auth.users (id) on delete cascade,
  eff_weeks      integer not null check (eff_weeks >= 1),
  last_week      integer not null,
  level          smallint not null check (level >= 1),
  config_version text not null references sim.shadow_configs (version),
  updated_at     timestamptz not null default pg_catalog.now(),
  primary key (member_id, creator_id),
  constraint shadow_pairs_not_self check (member_id <> creator_id)
);
comment on table sim.shadow_pairs is 'Package B: the progressive relationship of each viewer and creator pair in the shadow economy (effective active weeks, the last active week, the level). Kept through redemptions.';

-- Package C writes these: a reaction post and the original it reacts to (attribution for its whole eligible lifetime).
create table sim.shadow_reaction_links (
  reaction_post_id    uuid primary key references social.posts (id) on delete cascade,
  original_post_id    uuid references social.posts (id) on delete set null,
  original_creator_id uuid not null references auth.users (id) on delete cascade,
  created_at          timestamptz not null default pg_catalog.now()
);
comment on table sim.shadow_reaction_links is 'Package B: reaction attribution for the shadow economy (written by Package C reactions). The creator side of a qualified view of a reaction post is split between the original creator and the reaction contributor.';

create table sim.shadow_qualifications (
  member_id      uuid primary key references auth.users (id) on delete cascade,
  qualified_at   timestamptz not null default pg_catalog.now(),
  config_version text not null references sim.shadow_configs (version),
  detail         jsonb not null default '{}'::jsonb
);
comment on table sim.shadow_qualifications is 'Package B: members who met the shadow qualification once. Never repeated: later redemptions need only the available balance.';

create table sim.shadow_runs (
  id             bigint generated always as identity primary key,
  config_version text not null references sim.shadow_configs (version),
  actor          text not null,
  started_at     timestamptz not null default pg_catalog.now(),
  finished_at    timestamptz,
  detail         jsonb not null default '{}'::jsonb
);
comment on table sim.shadow_runs is 'Package B: each shadow engine run (who, when, what it added).';

alter table sim.shadow_configs enable row level security;
alter table sim.shadow_ledger enable row level security;
alter table sim.shadow_pairs enable row level security;
alter table sim.shadow_reaction_links enable row level security;
alter table sim.shadow_qualifications enable row level security;
alter table sim.shadow_runs enable row level security;
revoke all on sim.shadow_configs, sim.shadow_ledger, sim.shadow_pairs, sim.shadow_reaction_links, sim.shadow_qualifications, sim.shadow_runs
  from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 4. The engine

create function sim.shadow_config_active()
returns sim.shadow_configs
language sql
stable
set search_path = ''
as $$
  select c from sim.shadow_configs c where c.status = 'active';
$$;
revoke all on function sim.shadow_config_active() from public, anon, authenticated;

-- The level for a number of effective active weeks.
create function sim.shadow_level(p_eff integer, p_starts integer[])
returns smallint
language sql
immutable
set search_path = ''
as $$
  select coalesce(max(i), 1)::smallint from pg_catalog.generate_subscripts(p_starts, 1) i where p_starts[i] <= p_eff;
$$;
revoke all on function sim.shadow_level(integer, integer[]) from public, anon, authenticated;

-- A member's active days (the config's time zone): qualified views, posts and comments, never anything else.
create function sim.shadow_active_days(p_member uuid, p_tz text)
returns setof date
language sql
stable
set search_path = ''
as $$
  select (q.qualified_at at time zone p_tz)::date from sim.reading_qualifications q where q.member_id = p_member
  union
  select (p.created_at at time zone p_tz)::date from social.posts p where p.author_id = p_member and p.deleted_at is null
  union
  select (c.created_at at time zone p_tz)::date from social.comments c where c.author_id = p_member and c.deleted_at is null;
$$;
revoke all on function sim.shadow_active_days(uuid, text) from public, anon, authenticated;

-- Whether a live loyalty award is valid for the shadow economy: issued, approved after review, or refused only for a
-- volume cap the proposal does not have.
create function sim.shadow_award_valid(p_award sim.loyalty_awards, p_counted text[])
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_award.creator_id is not null
     and (p_award.outcome = 'issued'
          or (p_award.outcome = 'not_awarded' and p_award.reason = any (p_counted))
          or (p_award.outcome = 'pending_review'
              and exists (select 1 from sim.loyalty_ledger l where l.award_id = p_award.id and l.component = 'base' and l.status = 'approved')
              and not exists (select 1 from sim.loyalty_ledger l where l.award_id = p_award.id and l.status in ('rejected', 'reversal'))));
$$;
revoke all on function sim.shadow_award_valid(sim.loyalty_awards, text[]) from public, anon, authenticated;

create function sim.shadow_balance(p_member uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'lifetime', coalesce(sum(l.points) filter (where l.kind <> 'redemption'), 0),
    'redeemed', coalesce(-sum(l.points) filter (where l.kind = 'redemption'), 0),
    'available', coalesce(sum(l.points), 0))
  from sim.shadow_ledger l where l.member_id = p_member;
$$;
revoke all on function sim.shadow_balance(uuid) from public, anon, authenticated;

-- The qualification checks for a member, each separately.
create function sim.shadow_eligibility(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c sim.shadow_configs := sim.shadow_config_active();
  v_available numeric := (sim.shadow_balance(p_member) ->> 'available')::numeric;
  v_created timestamptz := (select u.created_at from auth.users u where u.id = p_member);
  v_verified boolean := exists (select 1 from auth.users u where u.id = p_member and u.email_confirmed_at is not null);
  v_active integer;
  v_checks jsonb;
begin
  select count(*) into v_active from sim.shadow_active_days(p_member, c.time_zone) d
  where d > ((pg_catalog.now() at time zone c.time_zone)::date - c.qualify_window_days);
  v_checks := pg_catalog.jsonb_build_object(
    'points', v_available >= c.min_redemption,
    'account_age', v_created <= pg_catalog.now() - pg_catalog.make_interval(days => c.qualify_account_age_days),
    'active_days', v_active >= c.qualify_active_days,
    'verified', v_verified,
    'policies', not ops.policies_outstanding(p_member),
    'good_standing', sim.in_good_standing(p_member));
  return pg_catalog.jsonb_build_object(
    'checks', v_checks,
    'eligible', not exists (select 1 from pg_catalog.jsonb_each(v_checks) e where e.value = 'false'::jsonb),
    'active_days', v_active, 'available', v_available,
    'qualified', exists (select 1 from sim.shadow_qualifications q where q.member_id = p_member));
end;
$$;
revoke all on function sim.shadow_eligibility(uuid) from public, anon, authenticated;

create function sim.shadow_run(p_actor text, p_limit integer default 20000)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c sim.shadow_configs := sim.shadow_config_active();
  v_run bigint;
  a sim.loyalty_awards;
  p sim.shadow_pairs;
  r sim.shadow_reaction_links;
  v_week integer;
  v_eff integer;
  v_level smallint;
  v_pts numeric;
  v_creator_pts numeric;
  v_views integer := 0;
  v_ref integer := 0;
  v_qual integer := 0;
  reg record;
  m jsonb;
  v_days date[];
  v_start date;
  v_ok boolean;
  v_so_far numeric;
  v_mpts numeric;
begin
  if not ops.feature_on('shadow_engine') then
    raise exception 'not_available' using detail = 'The shadow engine is switched off.';
  end if;
  if c.version is null then
    raise exception 'no active shadow configuration';
  end if;
  -- One run at a time.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('sim.shadow_run'));
  insert into sim.shadow_runs (config_version, actor) values (c.version, p_actor) returning id into v_run;

  -- Views, in the order they qualified. Each live award at most once (its source key).
  for a in
    select la.* from sim.loyalty_awards la
    where not exists (select 1 from sim.shadow_ledger l where l.source_key = 'shadow:view:' || la.id::text)
      and sim.shadow_award_valid(la, c.counted_reasons)
      and la.member_id <> la.creator_id
    order by la.qualified_at, la.id
    limit p_limit
  loop
    v_week := pg_catalog.floor(extract(epoch from (a.qualified_at - c.week_anchor)) / 604800)::integer;
    select * into p from sim.shadow_pairs sp where sp.member_id = a.member_id and sp.creator_id = a.creator_id for update;
    if p.member_id is null then
      v_eff := 1;
    elsif v_week <= p.last_week then
      v_eff := p.eff_weeks;
      v_week := p.last_week;
    elsif v_week - p.last_week - 1 <= c.grace_weeks then
      v_eff := p.eff_weeks + 1;
    else
      -- Gradual decay: one level for each missed week beyond the grace allowance; this week starts that level again.
      v_eff := c.level_start_weeks[greatest(1, sim.shadow_level(p.eff_weeks, c.level_start_weeks) - (v_week - p.last_week - 1 - c.grace_weeks))];
    end if;
    v_level := sim.shadow_level(v_eff, c.level_start_weeks);
    insert into sim.shadow_pairs (member_id, creator_id, eff_weeks, last_week, level, config_version)
    values (a.member_id, a.creator_id, v_eff, v_week, v_level, c.version)
    on conflict (member_id, creator_id) do update
      set eff_weeks = excluded.eff_weeks, last_week = excluded.last_week, level = excluded.level,
          config_version = excluded.config_version, updated_at = pg_catalog.now();
    v_pts := c.level_points[v_level];
    insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version, award_id, creator_id, post_id, level, week)
    values (a.member_id, 'view', v_pts, 'shadow:view:' || a.id::text, c.version, a.id, a.creator_id, a.post_id, v_level, v_week);
    v_creator_pts := pg_catalog.round(v_pts * c.creator_share, 1);
    select * into r from sim.shadow_reaction_links rl where rl.reaction_post_id = a.post_id;
    if r.reaction_post_id is not null and r.original_creator_id <> a.creator_id then
      -- A reaction: the creator side is shared; the viewer never earns a creator share of their own original.
      if r.original_creator_id <> a.member_id and pg_catalog.round(v_creator_pts * c.reaction_original_share, 1) > 0 then
        insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version, award_id, creator_id, post_id, level, week, detail)
        values (r.original_creator_id, 'reaction_original', pg_catalog.round(v_creator_pts * c.reaction_original_share, 1),
                'shadow:reaction_original:' || a.id::text, c.version, a.id, a.creator_id, a.post_id, v_level, v_week,
                pg_catalog.jsonb_build_object('viewer', a.member_id, 'original_post', r.original_post_id));
      end if;
      v_creator_pts := pg_catalog.round(v_creator_pts * (1 - c.reaction_original_share), 1);
    end if;
    if v_creator_pts > 0 then
      insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version, award_id, creator_id, post_id, level, week, detail)
      values (a.creator_id, 'creator', v_creator_pts, 'shadow:creator:' || a.id::text, c.version, a.id, a.creator_id, a.post_id, v_level, v_week,
              pg_catalog.jsonb_build_object('viewer', a.member_id));
    end if;
    v_views := v_views + 1;
  end loop;

  -- Referral milestones: people who joined through a member's referral link, in good standing, never the referrer
  -- themselves; at most the cap per referral; never split.
  for reg in
    select rg.user_id, rg.referrer_id, u.created_at, u.email_confirmed_at is not null as verified
    from ops.registrations rg join auth.users u on u.id = rg.user_id
    where rg.kind = 'referral' and rg.referrer_id is not null and rg.referrer_id <> rg.user_id
      and sim.in_good_standing(rg.user_id) and sim.in_good_standing(rg.referrer_id)
      and exists (select 1 from auth.users ru where ru.id = rg.referrer_id)
  loop
    v_days := array(select d from sim.shadow_active_days(reg.user_id, c.time_zone) d order by d);
    v_start := (reg.created_at at time zone c.time_zone)::date;
    v_so_far := coalesce((select sum(l.points) from sim.shadow_ledger l
                          where l.kind = 'referral' and l.member_id = reg.referrer_id
                            and l.source_key like 'shadow:referral:' || reg.user_id::text || ':%'), 0);
    for m in select x from pg_catalog.jsonb_array_elements(c.referral_milestones) x loop
      exit when c.referral_cap > 0 and v_so_far >= c.referral_cap;
      continue when exists (select 1 from sim.shadow_ledger l
                            where l.source_key = 'shadow:referral:' || reg.user_id::text || ':' || (m ->> 'key'));
      v_ok := case m ->> 'rule'
                when 'verified' then reg.verified
                when 'active_days' then reg.verified and pg_catalog.cardinality(v_days) >= (m ->> 'n')::integer
                when 'active_after_days' then reg.verified and exists (select 1 from unnest(v_days) d where d >= v_start + (m ->> 'n')::integer)
                else false end;
      continue when not v_ok;
      v_mpts := (m ->> 'points')::numeric;
      if c.referral_cap > 0 then
        v_mpts := least(v_mpts, c.referral_cap - v_so_far);
      end if;
      continue when v_mpts <= 0;
      insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version, detail)
      values (reg.referrer_id, 'referral', v_mpts, 'shadow:referral:' || reg.user_id::text || ':' || (m ->> 'key'), c.version,
              pg_catalog.jsonb_build_object('milestone', m ->> 'key', 'referred', reg.user_id));
      v_so_far := v_so_far + v_mpts;
      v_ref := v_ref + 1;
    end loop;
  end loop;

  -- Qualification, once per member.
  insert into sim.shadow_qualifications (member_id, config_version, detail)
  select b.member_id, c.version, sim.shadow_eligibility(b.member_id)
  from (select distinct l.member_id from sim.shadow_ledger l) b
  where not exists (select 1 from sim.shadow_qualifications q where q.member_id = b.member_id)
    and (sim.shadow_eligibility(b.member_id) ->> 'eligible')::boolean;
  get diagnostics v_qual = row_count;

  update sim.shadow_runs set finished_at = pg_catalog.now(),
         detail = pg_catalog.jsonb_build_object('views', v_views, 'referral_milestones', v_ref, 'qualified', v_qual,
                                                'more', v_views = p_limit)
  where id = v_run;
  return pg_catalog.jsonb_build_object('run', v_run, 'config', c.version, 'views', v_views, 'referral_milestones', v_ref,
                                       'qualified', v_qual, 'more', v_views = p_limit);
end;
$$;
revoke all on function sim.shadow_run(text, integer) from public, anon, authenticated;

-- Reconciliation: every entry traceable and priced by its configuration, every balance non-negative, every referral
-- within its cap, and the backlog of valid live awards not yet in the shadow ledger.
create function sim.shadow_reconcile()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with checks as (
    select
      (select count(*) from sim.shadow_ledger l
        where l.kind = 'view' and (l.award_id is null or not exists (select 1 from sim.loyalty_awards a where a.id = l.award_id))) as untraceable_views,
      (select count(*) from sim.shadow_ledger l join sim.shadow_configs c on c.version = l.config_version
        where l.kind = 'view' and l.points <> c.level_points[l.level]) as mispriced_views,
      (select count(*) from (
         select l.award_id from sim.shadow_ledger l
         join sim.shadow_configs c on c.version = l.config_version
         join sim.shadow_ledger v on v.source_key = 'shadow:view:' || l.award_id::text
         where l.kind in ('creator', 'reaction_original')
         group by l.award_id, v.points, c.creator_share
         having sum(l.points) > pg_catalog.round(v.points * c.creator_share, 1) + 0.1) o) as overpaid_creators,
      (select count(*) from (select l.member_id from sim.shadow_ledger l group by l.member_id having sum(l.points) < 0) n) as negative_balances,
      (select count(*) from (select pg_catalog.split_part(l.source_key, ':', 3) from sim.shadow_ledger l
                              join sim.shadow_configs c on c.version = l.config_version
                              where l.kind = 'referral' group by 1, c.referral_cap having c.referral_cap > 0 and sum(l.points) > c.referral_cap) n) as referrals_over_cap,
      (select count(*) from sim.loyalty_awards a
        where sim.shadow_award_valid(a, (sim.shadow_config_active()).counted_reasons) and a.member_id <> a.creator_id
          and not exists (select 1 from sim.shadow_ledger l where l.source_key = 'shadow:view:' || a.id::text)) as backlog)
  select pg_catalog.jsonb_build_object(
    'ok', untraceable_views = 0 and mispriced_views = 0 and overpaid_creators = 0 and negative_balances = 0 and referrals_over_cap = 0,
    'untraceable_views', untraceable_views, 'mispriced_views', mispriced_views, 'overpaid_creators', overpaid_creators,
    'negative_balances', negative_balances, 'referrals_over_cap', referrals_over_cap, 'backlog', backlog,
    'ledger_total', (select coalesce(sum(l.points), 0) from sim.shadow_ledger l),
    'balances_total', (select coalesce(sum((sim.shadow_balance(m.member_id) ->> 'available')::numeric), 0)
                       from (select distinct l.member_id from sim.shadow_ledger l) m))
  from checks;
$$;
revoke all on function sim.shadow_reconcile() from public, anon, authenticated;

-- Integrity reporting (the founder decides; nothing is held or reversed automatically in the shadow economy).
-- Founder reporting for the shadow engine (ops, like the other reporting-class figures: the engine itself never tells
-- sample or synthetic accounts apart, founder decisions F10 to F12, check 092).
create function ops.shadow_integrity_report(p_days integer default 28)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'days', p_days,
    -- Repeated consumption of one post never reaches this ledger (the live engine awards a post once per member, and
    -- each shadow entry is keyed by its award); attempts stay in the reading engine's own refusals, which only the
    -- reading engine reads (reading separation, check 065).
    -- Pairs who view each other's posts, both ways, at least five times each.
    'reciprocal_pairs', (select count(*) from (
                           select v.member_id, v.creator_id from sim.shadow_ledger v
                           where v.kind = 'view' and v.created_at > pg_catalog.now() - pg_catalog.make_interval(days => p_days)
                           group by v.member_id, v.creator_id having count(*) >= 5) a
                         where a.member_id < a.creator_id
                           and exists (select 1 from sim.shadow_ledger w
                                       where w.kind = 'view' and w.member_id = a.creator_id and w.creator_id = a.member_id
                                         and w.created_at > pg_catalog.now() - pg_catalog.make_interval(days => p_days)
                                       group by w.member_id having count(*) >= 5)),
    -- The live engine's coordinated or farming signals in the period.
    'coordinated_signals', (select count(*) from sim.integrity_flags f where f.day > (pg_catalog.now() - pg_catalog.make_interval(days => p_days))::date),
    -- Referrals that earned nothing because the person who joined never verified, is managed or is restricted.
    'invalid_referrals', (select count(*) from ops.registrations r
                          where r.kind = 'referral' and r.referrer_id is not null
                            and (r.referrer_id = r.user_id or ops.is_managed(r.user_id) or not sim.in_good_standing(r.user_id)
                                 or not exists (select 1 from auth.users u where u.id = r.user_id and u.email_confirmed_at is not null))),
    -- The share of all shadow points held by the top 5 members.
    'top5_share', (select pg_catalog.round(coalesce(sum(t.s) / nullif((select sum(l.points) from sim.shadow_ledger l where l.kind <> 'redemption'), 0), 0), 3)
                   from (select sum(l.points) s from sim.shadow_ledger l where l.kind <> 'redemption'
                         group by l.member_id order by 1 desc limit 5) t),
    -- Points from activity that involves a Splitpost-managed account (sample creators, synthetic fans) or is otherwise
    -- not the genuine ecosystem (reporting classes 2 and 3).
    'sample_assisted_points', (select coalesce(sum(l.points), 0) from sim.shadow_ledger l
                               where l.kind in ('view', 'creator', 'reaction_original')
                                 and analytics.reporting_class(coalesce((l.detail ->> 'viewer')::uuid, l.member_id), l.creator_id) <> 1),
    -- Shadow points from the genuine ecosystem only (reporting class 1: no Splitpost-managed account involved).
    'genuine_points', (select coalesce(sum(l.points), 0) from sim.shadow_ledger l
                       where l.kind <> 'redemption' and (l.creator_id is null
                             or analytics.reporting_class(coalesce((l.detail ->> 'viewer')::uuid, l.member_id), l.creator_id) = 1)));
$$;
revoke all on function ops.shadow_integrity_report(integer) from public, anon, authenticated;


-- The live economy's figures beside the shadow ones (read only): confirmed loyalty points net of reversals, and the
-- live awards the shadow engine counts as valid.
create function sim.shadow_live_figures(p_counted text[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'loyalty_points', (select coalesce(sum(l.points) filter (where l.status in ('recognized', 'approved')), 0)
                              - coalesce(sum(l.points) filter (where l.status = 'reversal'), 0)
                       from sim.loyalty_ledger l),
    'loyalty_awards_valid', (select count(*) from sim.loyalty_awards a where sim.shadow_award_valid(a, p_counted)));
$$;
revoke all on function sim.shadow_live_figures(text[]) from public, anon, authenticated;


-- ---------------------------------------------------------------------------
-- 5. Founder functions

create function public.app_founder_shadow_run()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_founder uuid := social.current_founder();
begin
  if v_founder is null then
    raise exception 'not_founder';
  end if;
  return sim.shadow_run('founder:' || v_founder::text);
end;
$$;
comment on function public.app_founder_shadow_run() is 'Package B: the founder runs the shadow engine (while shadow_engine is on). Idempotent: each live award, referral milestone and qualification is recorded at most once.';

create function public.app_founder_shadow_report(p_days integer default 28)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c sim.shadow_configs := sim.shadow_config_active();
  v_days integer := least(greatest(coalesce(p_days, 28), 1), 366);
  v_since timestamptz := pg_catalog.now() - pg_catalog.make_interval(days => v_days);
  v_issued numeric;
  v_available numeric;
  v_integrity jsonb;
begin
  if social.current_founder() is null then
    raise exception 'not_founder';
  end if;
  v_integrity := ops.shadow_integrity_report(v_days);
  select coalesce(sum(l.points), 0) into v_issued from sim.shadow_ledger l where l.kind <> 'redemption';
  select coalesce(sum(l.points), 0) into v_available from sim.shadow_ledger l;
  return pg_catalog.jsonb_build_object(
    'label', 'Simulation only: the proposed v3.1 economy computed beside the live one. Never a member balance, never paid. Money values are research assumptions.',
    'switch_on', ops.feature_on('shadow_engine'),
    'config', to_jsonb(c) - 'created_by',
    'last_run', (select to_jsonb(r) from sim.shadow_runs r order by r.id desc limit 1),
    'issued', pg_catalog.jsonb_build_object(
      'total', v_issued,
      'by_kind', (select coalesce(pg_catalog.jsonb_object_agg(k.kind, k.s), '{}'::jsonb)
                  from (select l.kind, sum(l.points) s from sim.shadow_ledger l group by l.kind) k),
      'period', (select coalesce(sum(l.points), 0) from sim.shadow_ledger l where l.kind <> 'redemption' and l.created_at > v_since),
      'members', (select count(distinct l.member_id) from sim.shadow_ledger l where l.kind in ('view', 'referral')),
      'creators', (select count(distinct l.member_id) from sim.shadow_ledger l where l.kind in ('creator', 'reaction_original')),
      'per_member', (select pg_catalog.round(coalesce(avg(s), 0), 1) from (select sum(l.points) s from sim.shadow_ledger l where l.kind in ('view', 'referral') group by l.member_id) x),
      'per_creator', (select pg_catalog.round(coalesce(avg(s), 0), 1) from (select sum(l.points) s from sim.shadow_ledger l where l.kind in ('creator', 'reaction_original') group by l.member_id) x),
      'per_interaction', (select pg_catalog.round(coalesce(avg(l.points), 0), 2) from sim.shadow_ledger l where l.kind = 'view'),
      'genuine', (v_integrity ->> 'genuine_points')::numeric),
    'levels', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', n.i, 'name', c.level_names[n.i],
                                                                                   'points', c.level_points[n.i], 'pairs',
                                                                                   (select count(*) from sim.shadow_pairs p where p.level = n.i)) order by n.i), '[]'::jsonb)
               from pg_catalog.generate_subscripts(c.level_names, 1) n(i)),
    'qualification', pg_catalog.jsonb_build_object(
      'qualified', (select count(*) from sim.shadow_qualifications),
      'members_with_points', (select count(distinct l.member_id) from sim.shadow_ledger l),
      'median_days_to_threshold', (
        select pg_catalog.percentile_cont(0.5) within group (order by d)
        from (select extract(epoch from min(x.created_at) filter (where x.running >= c.min_redemption) - min(x.created_at)) / 86400 d
              from (select l.member_id, l.created_at, sum(l.points) filter (where l.kind <> 'redemption')
                             over (partition by l.member_id order by l.created_at, l.id) running
                    from sim.shadow_ledger l) x
              group by x.member_id having max(x.running) >= c.min_redemption) t)),
    'redemption', pg_catalog.jsonb_build_object(
      'count', (select count(*) from sim.shadow_ledger l where l.kind = 'redemption'),
      'points', (select coalesce(-sum(l.points), 0) from sim.shadow_ledger l where l.kind = 'redemption'),
      'members', (select count(distinct l.member_id) from sim.shadow_ledger l where l.kind = 'redemption')),
    -- Research figures at the configured valuation: cents, never shown to members.
    'money', pg_catalog.jsonb_build_object(
      'cents_per_1000', c.cents_per_1000,
      'issued_cents', pg_catalog.round(v_issued * c.cents_per_1000 / 1000),
      'outstanding_cents', pg_catalog.round(v_available * c.cents_per_1000 / 1000),
      'redeemable_outstanding_cents', pg_catalog.round(coalesce((select sum(b.a) from (
                                         select sum(l.points) a from sim.shadow_ledger l
                                         where exists (select 1 from sim.shadow_qualifications q where q.member_id = l.member_id)
                                         group by l.member_id having sum(l.points) >= c.min_redemption) b), 0) * c.cents_per_1000 / 1000),
      -- At 50/50, advertising must bring in twice the members' share.
      'revenue_required_cents', pg_catalog.round(v_issued * c.cents_per_1000 / 1000 * 2),
      'revenue_recorded_cents', (select coalesce(sum(e.net_cents), 0) from sim.revenue_entries e)),
    'live', sim.shadow_live_figures(c.counted_reasons),
    'reconciliation', sim.shadow_reconcile(),
    'integrity', v_integrity - 'genuine_points');
end;
$$;
comment on function public.app_founder_shadow_report(integer) is 'Package B: founder only. The shadow (proposed v3.1) economy beside the live one: issuance, levels, qualification, simulated redemption, research money figures, reconciliation and integrity. Labelled simulation.';

create function public.app_founder_shadow_redeem(p_member uuid, p_points integer, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_founder uuid := social.current_founder();
  c sim.shadow_configs := sim.shadow_config_active();
  v_available numeric;
  v_key text;
begin
  if v_founder is null then
    raise exception 'not_founder';
  end if;
  if not ops.feature_on('shadow_engine') then
    raise exception 'not_available';
  end if;
  if p_reason is null or pg_catalog.length(pg_catalog.btrim(p_reason)) not between 3 and 300 then
    raise exception 'reason_required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('sim.shadow_redeem:' || p_member::text));
  if not exists (select 1 from sim.shadow_qualifications q where q.member_id = p_member) then
    raise exception 'not_qualified';
  end if;
  v_available := (sim.shadow_balance(p_member) ->> 'available')::numeric;
  if p_points is null or p_points < c.min_redemption or p_points > v_available then
    raise exception 'invalid_amount' using detail = pg_catalog.format('Between %s and the available %s points.', c.min_redemption, v_available);
  end if;
  v_key := 'shadow:redemption:' || p_member::text || ':' || (select count(*) + 1 from sim.shadow_ledger l where l.member_id = p_member and l.kind = 'redemption')::text;
  insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version, detail)
  values (p_member, 'redemption', -p_points, v_key, c.version,
          pg_catalog.jsonb_build_object('by', v_founder, 'reason', p_reason,
                                        'simulated_cents', pg_catalog.round(p_points * c.cents_per_1000 / 1000)));
  return sim.shadow_balance(p_member) || pg_catalog.jsonb_build_object('simulated_cents', pg_catalog.round(p_points * c.cents_per_1000 / 1000));
end;
$$;
comment on function public.app_founder_shadow_redeem(uuid, integer, text) is 'Package B: founder only, research. A simulated redemption: deducts the points from the member''s SHADOW balance (never their real points), at least the minimum redemption and at most what is available, for a member who qualified once. Levels and achievements are kept. Nothing is paid.';

create function public.app_founder_shadow_config_propose(p_config jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_founder uuid := social.current_founder();
  a sim.shadow_configs := sim.shadow_config_active();
  v sim.shadow_configs;
begin
  if v_founder is null then
    raise exception 'not_founder';
  end if;
  if p_config is null or pg_catalog.jsonb_typeof(p_config) <> 'object' or (p_config ->> 'version') is null or (p_config ->> 'source') is null then
    raise exception 'invalid_config' using detail = 'A version and a source are required; every other parameter defaults to the active version.';
  end if;
  if exists (select 1 from pg_catalog.jsonb_object_keys(p_config) k
             where k not in ('version', 'source', 'cents_per_1000', 'min_redemption', 'level_names', 'level_start_weeks', 'level_points',
                             'creator_share', 'reaction_original_share', 'repost_points', 'referral_milestones', 'referral_cap',
                             'qualify_account_age_days', 'qualify_active_days', 'qualify_window_days', 'grace_weeks', 'counted_reasons')) then
    raise exception 'invalid_config' using detail = 'Unknown parameter.';
  end if;
  -- Unnamed parameters keep the active version's values; the weeks and time zone always follow the live engine's.
  v := pg_catalog.jsonb_populate_record(a, p_config - 'status' - 'created_by' - 'created_at' - 'activated_at' - 'time_zone' - 'week_anchor');
  v.status := 'draft';
  v.created_by := 'founder:' || v_founder::text;
  v.created_at := pg_catalog.now();
  v.activated_at := null;
  begin
    insert into sim.shadow_configs select v.*;
  exception
    when unique_violation then raise exception 'version_exists';
    when check_violation or invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range then
      raise exception 'invalid_config' using detail = sqlerrm;
  end;
  return v.version;
end;
$$;
comment on function public.app_founder_shadow_config_propose(jsonb) is 'Package B: founder only. A new shadow configuration version as a draft (unnamed parameters copy the active version). Validated; used versions are immutable.';

create function public.app_founder_shadow_config_activate(p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if social.current_founder() is null then
    raise exception 'not_founder';
  end if;
  if not exists (select 1 from sim.shadow_configs c where c.version = p_version and c.status = 'draft') then
    raise exception 'not_a_draft';
  end if;
  -- Applies to shadow entries from now on; every earlier entry keeps the version it was computed with.
  update sim.shadow_configs set status = 'retired' where status = 'active';
  update sim.shadow_configs set status = 'active', activated_at = pg_catalog.now() where version = p_version;
end;
$$;
comment on function public.app_founder_shadow_config_activate(text) is 'Package B: founder only. Puts a draft shadow configuration in force for entries from now on (the previous one retires; earlier entries keep their version).';

revoke all on function public.app_founder_shadow_run(), public.app_founder_shadow_report(integer),
  public.app_founder_shadow_redeem(uuid, integer, text), public.app_founder_shadow_config_propose(jsonb),
  public.app_founder_shadow_config_activate(text) from public, anon;
grant execute on function public.app_founder_shadow_run(), public.app_founder_shadow_report(integer),
  public.app_founder_shadow_redeem(uuid, integer, text), public.app_founder_shadow_config_propose(jsonb),
  public.app_founder_shadow_config_activate(text) to authenticated;
