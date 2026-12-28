-- SP-PRODUCT-005I (Staging): the live Connection Points engine extension, behind the live_points switch (created off by
-- 20270129200000). Founder decisions of Dec 18, 2026 (consolidated implementation authorization: Staging
-- implementation; no Production activation, no economic activation). Held from member Production until a separate
-- release approval; turning live_points on is the founder's own, separate economic gate.
--
-- Switch OFF (as created): every function answers exactly as before. The award path (sim.loyalty_award) runs the
-- configuration in force (loyalty-eb2-a with reading-v3 on Staging): a viewer earns 4 CP per qualified view, Boost +4
-- and Boost Plus +10 weekly, a referral 10; creators and reaction authors earn nothing. Nothing is backfilled and no
-- balance, award or ledger row changes.
--
-- Switch ON (founder only, Operational switches, recorded):
--   1. One balance, separate sources. Every loyalty ledger row carries its earning source (sim.loyalty_ledger
--      .earning_source, derived from its component: view, creator_share or reaction_share); referral points stay in
--      the legacy ledger as referral actions (sim.loyalty_live_sources names them 'referral'). The one balance
--      (app_points_balance) counts them all, as it already counts every confirmed entry of both ledgers.
--   2. Progression per viewer and creator relationship: 4, 6, 8, 10, 15 CP per qualified view (New, Growing, Regular,
--      Loyal, Champion at 1, 2, 4, 8 and 12 active weeks; a missed week within the grace allowance keeps the level,
--      each one beyond it drops one level), counted from the pair's earlier awards, so existing relationships keep
--      their history. It replaces Boost and Boost Plus: no bonus is awarded while the switch is on (earlier bonus rows
--      are untouched).
--   3. The creator side: a qualified view of a post also awards its creator creator_share of the viewer's points
--      (sim.loyalty_live_settings, founder only, default 1.000: the locked v3.1 value). A reaction's creator side is
--      shared 50/50 between the original creator and the reaction author (original floor(half), the author the
--      rest), decided at each award from the original's state then; earlier awards never change:
--        original active                         50 / 50
--        original voluntarily deleted (or erased) 0 / 100
--        original account deleted                0 / 100 (the reaction is then an ordinary post of its author)
--        original removed by moderation          original's 50 WITHHELD (recorded, paid to nobody) / 50
--        moderation removal reversed             50 / 50 again
--      plus two safeguards: the viewer never earns the original's share of a take on their own post, and a confirmed
--      integrity finding about the original creator withholds their share (both recorded as withheld).
--   4. Referral: exactly 10 CP once per joiner (the unique referral key). No milestone of any kind is awarded live
--      (the shadow simulation keeps its own record); a separate referral recognition entry is not written.
--   5. Only a server-confirmed qualified view earns (reading-v3 and the video threshold, unchanged). Reposts, likes,
--      saves, comments, shares, opens, previews and scrolling earn 0: while the switch is on, the legacy ledger
--      accepts no new issuance but referrals and the founder's feedback recognition (decisions on existing entries
--      are unaffected).
--   6. Qualification threshold 2,500 CP, provisional, stored as configuration (redemption and payouts stay disabled;
--      nothing reads it to pay).
--   7. Integrity: every existing eligibility, duplicate, integrity, review hold and emergency control applies to the
--      award exactly as before (the creator side follows its award: held, declined or reversed with it). New: a view
--      ring (reciprocal or clustered viewing among a small set of accounts in the lookback window) holds the award
--      for the founder's review; such a hold never releases on its due date by itself (sim.loyalty_expire_holds).
--   8. Diminishing rewards stay in the shadow simulation only. Valuation stays founder only (shadow configuration);
--      every balance stays simulated and not redeemable.
--   9. Founder and sample accounts are identifiable: each award's creator side records the account class of the
--      viewer, the creator and the original creator at the time (analytics.class_for: founder, test, simulated,
--      actual), and sim.loyalty_live_report separates them. No account is exempt from any rule (the existing sample
--      guard still writes no entry for a Splitpost-managed sample account).
--
-- No member function is added or changed. Rollback: scripts/db/staging-rollback-sp005-live-engine.sql (tested by
-- scripts/db/rollback-sp005-live-engine-test.sh).

-- ---------------------------------------------------------------------------
-- 1. The founder-only configuration.

create table sim.loyalty_live_settings (
  id                      boolean primary key default true check (id),
  version                 integer not null default 1 check (version >= 1),
  level_names             text[] not null default array['New', 'Growing', 'Regular', 'Loyal', 'Champion'],
  level_start_weeks       integer[] not null default array[1, 2, 4, 8, 12],
  level_points            integer[] not null default array[4, 6, 8, 10, 15],
  grace_weeks             integer not null default 2 check (grace_weeks between 0 and 52),
  creator_share           numeric(4, 3) not null default 1.000 check (creator_share between 0 and 1),
  qualification_threshold integer not null default 2500 check (qualification_threshold between 1 and 10000000),
  threshold_provisional   boolean not null default true,
  ring_lookback_days      integer not null default 14 check (ring_lookback_days between 1 and 90),
  ring_min_views          integer not null default 6 check (ring_min_views between 2 and 1000),
  ring_max_accounts       integer not null default 4 check (ring_max_accounts between 2 and 20),
  ring_min_return_views   integer not null default 3 check (ring_min_return_views between 1 and 1000),
  updated_at              timestamptz not null default pg_catalog.now(),
  updated_by              text not null default 'migration',
  constraint loyalty_live_settings_levels check (
    pg_catalog.cardinality(level_names) between 1 and 10
    and pg_catalog.cardinality(level_start_weeks) = pg_catalog.cardinality(level_names)
    and pg_catalog.cardinality(level_points) = pg_catalog.cardinality(level_names)
    and level_start_weeks[1] = 1 and 0 < all (level_points) and 1000 >= all (level_points))
);
comment on table sim.loyalty_live_settings is 'SP-PRODUCT-005I (20270129300000): the live_points configuration, one row, founder only (ops.set_loyalty_live_settings, recorded in sim.loyalty_live_setting_events; no member, delegate or client role can read or set it). Defaults: levels New/Growing/Regular/Loyal/Champion at 1/2/4/8/12 active weeks earning 4/6/8/10/15 CP per qualified view, grace 2 weeks; creator_share 1.000 (the creator side is the viewer''s points, the locked v3.1 value); qualification threshold 2,500 CP, provisional; the view ring: 14 days, at least 6 views by the viewer, at most 4 accounts, each creator viewing the viewer back at least 3 times.';
insert into sim.loyalty_live_settings (id) values (true);

create table sim.loyalty_live_setting_events (
  id         bigint generated always as identity primary key,
  version    integer not null,
  before     jsonb not null,
  after      jsonb not null,
  actor      text not null check (actor ~ '^[a-z][a-z0-9._-]{1,39}$'),
  reason     text not null check (char_length(reason) between 3 and 300),
  changed_at timestamptz not null default pg_catalog.now()
);
comment on table sim.loyalty_live_setting_events is 'SP-PRODUCT-005I: every change of sim.loyalty_live_settings (before, after, the founder''s actor, the reason). Append-only.';
create trigger loyalty_live_setting_events_append_only before update or delete on sim.loyalty_live_setting_events
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

-- Only the founder's own actor (never a delegate) changes the configuration; each change is a new version, recorded.
create function ops.set_loyalty_live_settings(p_actor text, p_reason text, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before sim.loyalty_live_settings;
  v_after sim.loyalty_live_settings;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if sim.loyalty_actor_authority(p_actor, 'config') is distinct from 'founder' then
    raise exception 'not_authorized' using errcode = 'P0001', detail = 'Only the founder changes the live Connection Points configuration.';
  end if;
  if char_length(v_reason) not between 3 and 300 or p_changes is null or pg_catalog.jsonb_typeof(p_changes) <> 'object'
     or exists (select 1 from pg_catalog.jsonb_object_keys(p_changes) k
                where k not in ('level_names', 'level_start_weeks', 'level_points', 'grace_weeks', 'creator_share',
                                'qualification_threshold', 'threshold_provisional', 'ring_lookback_days', 'ring_min_views',
                                'ring_max_accounts', 'ring_min_return_views')) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select * into v_before from sim.loyalty_live_settings s where s.id for update;
  v_after := pg_catalog.jsonb_populate_record(v_before, p_changes);
  if (select pg_catalog.bool_and(v_after.level_start_weeks[i] > v_after.level_start_weeks[i - 1] and v_after.level_points[i] >= v_after.level_points[i - 1])
      from pg_catalog.generate_series(2, pg_catalog.cardinality(v_after.level_start_weeks)) i) is false then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'Levels start on rising weeks and never earn less than the level before.';
  end if;
  update sim.loyalty_live_settings
  set level_names = v_after.level_names, level_start_weeks = v_after.level_start_weeks, level_points = v_after.level_points,
      grace_weeks = v_after.grace_weeks, creator_share = v_after.creator_share,
      qualification_threshold = v_after.qualification_threshold, threshold_provisional = v_after.threshold_provisional,
      ring_lookback_days = v_after.ring_lookback_days, ring_min_views = v_after.ring_min_views,
      ring_max_accounts = v_after.ring_max_accounts, ring_min_return_views = v_after.ring_min_return_views,
      version = v_before.version + 1, updated_at = pg_catalog.now(), updated_by = p_actor
  where id
  returning * into v_after;
  insert into sim.loyalty_live_setting_events (version, before, after, actor, reason)
  values (v_after.version, pg_catalog.to_jsonb(v_before), pg_catalog.to_jsonb(v_after), p_actor, v_reason);
  return pg_catalog.to_jsonb(v_after);
end;
$$;
revoke all on function ops.set_loyalty_live_settings(text, text, jsonb) from public, anon, authenticated, service_role;
comment on function ops.set_loyalty_live_settings(text, text, jsonb) is 'SQL editor, the founder''s actor only (sim.loyalty_actor_authority: founder, never a delegate): changes the live_points configuration (levels, grace, creator_share, the provisional qualification threshold, the view ring), with a reason; a new version, recorded with before and after in sim.loyalty_live_setting_events. 20270129300000.';

create function sim.loyalty_live_settings_current()
returns sim.loyalty_live_settings
language sql
stable
security definer
set search_path = ''
as $$
  select s from sim.loyalty_live_settings s where s.id;
$$;
revoke all on function sim.loyalty_live_settings_current() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. One balance, separate sources: each loyalty ledger row names its earning source.

alter table sim.loyalty_ledger drop constraint loyalty_ledger_component_check;
alter table sim.loyalty_ledger add constraint loyalty_ledger_component_check
  check (component in ('base', 'bonus', 'creator_share', 'reaction_share'));
alter table sim.loyalty_ledger
  add column earning_source text generated always as (
    case component when 'creator_share' then 'creator_share' when 'reaction_share' then 'reaction_share' else 'view' end) stored;
comment on column sim.loyalty_ledger.earning_source is 'SP-PRODUCT-005I (20270129300000): where the points come from, derived from the component (never written): view (base and bonus: the member''s own qualified view, including earlier Boost and Boost Plus), creator_share (the creator side of a qualified view of the member''s post, or the original creator''s share of a reaction to it) or reaction_share (the reaction author''s share). Referral points are in the legacy ledger (action qualified_referral or own_audience_referral).';

-- The creator side of each award under live_points: who was paid, who was not and why, with the account classes then.
create table sim.loyalty_live_shares (
  award_id            bigint primary key references sim.loyalty_awards (id) on delete cascade,
  viewer_id           uuid not null references auth.users (id) on delete cascade,
  post_id             uuid not null,
  creator_id          uuid references auth.users (id) on delete set null,
  level               smallint not null check (level >= 1),
  level_name          text not null,
  view_points         integer not null check (view_points > 0),
  creator_side        integer not null check (creator_side >= 0),
  attribution         text not null check (attribution in ('post', 'reaction_active', 'original_deleted', 'original_account_deleted',
                                                           'original_removed_by_moderation', 'viewer_is_original_creator',
                                                           'original_integrity_confirmed')),
  original_creator_id uuid references auth.users (id) on delete set null,
  original_post_id    uuid,
  creator_points      integer not null check (creator_points >= 0),
  original_points     integer not null check (original_points >= 0),
  withheld_points     integer not null check (withheld_points >= 0),
  withheld_reason     text check (withheld_reason is null or withheld_reason in ('original_removed_by_moderation', 'viewer_is_original_creator',
                                                                                 'original_integrity_confirmed')),
  viewer_class        text not null,
  creator_class       text,
  original_class      text,
  settings_version    integer not null,
  ring                jsonb,
  created_at          timestamptz not null default pg_catalog.now(),
  constraint loyalty_live_shares_sum check (creator_points + original_points + withheld_points = creator_side),
  constraint loyalty_live_shares_withheld check (withheld_reason is not null or withheld_points = 0)
);
comment on table sim.loyalty_live_shares is 'SP-PRODUCT-005I (20270129300000): the creator side of each live_points award, decided once at the award (future awards only; never changed): the relationship level and the viewer''s points, how the creator side was attributed (an ordinary post, or a reaction and its original''s state then), the points to the post''s creator (creator_share, or reaction_share on a reaction) and to the original creator, the points WITHHELD (recorded, paid to nobody) and why, and the account classes of the viewer, the creator and the original creator (founder, test, simulated, actual) so reports separate them. The ledger rows themselves are in sim.loyalty_ledger (the sample guard writes none for a Splitpost-managed sample account). Append-only; deleted with the award.';
create index loyalty_live_shares_creator on sim.loyalty_live_shares (creator_id, created_at);
create index loyalty_live_shares_original on sim.loyalty_live_shares (original_creator_id, created_at) where original_creator_id is not null;
create trigger loyalty_live_shares_append_only before update or delete on sim.loyalty_live_shares
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();

do $$
declare
  t text;
begin
  foreach t in array array['sim.loyalty_live_settings', 'sim.loyalty_live_setting_events', 'sim.loyalty_live_shares'] loop
    execute pg_catalog.format('alter table %s enable row level security', t);
    execute pg_catalog.format('revoke all on table %s from public, anon, authenticated, service_role', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. The engine's live steps (server only; none callable by members).

-- The relationship level of a viewer and creator for a qualified view at p_at: the pair's earlier awards (issued or
-- held, never a refused or declined one; Clique loyalty awards made before the switch count: relationship history)
-- give their active weeks in the loyalty configuration's weeks, with this view's week last.
create function sim.loyalty_live_level(p_ls sim.loyalty_live_settings, p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  w integer;
  v_last integer;
  v_eff integer;
  v_level integer;
  v_now integer := pg_catalog.floor(extract(epoch from (p_at - p_cfg.period_anchor)) / 604800)::integer;
  v_weeks integer := 0;
begin
  for w in
    select x.w from (
      select distinct pg_catalog.floor(extract(epoch from (a.qualified_at - p_cfg.period_anchor)) / 604800)::integer as w
      from sim.loyalty_awards a
      where a.member_id = p_member and a.creator_id = p_creator and a.outcome <> 'not_awarded' and a.qualified_at < p_at
        and sim.loyalty_award_state(a.id) <> 'rejected') x
    where x.w <= v_now
    union
    select v_now
    order by 1
  loop
    if v_eff is null then
      v_eff := 1;
    elsif w = v_last then
      null;
    elsif w - v_last - 1 <= p_ls.grace_weeks then
      v_eff := v_eff + 1;
    else
      -- Gradual decay: one level for each missed week beyond the grace allowance; this week starts that level again.
      select coalesce(max(i), 1) into v_level from pg_catalog.generate_subscripts(p_ls.level_start_weeks, 1) i where p_ls.level_start_weeks[i] <= v_eff;
      v_eff := p_ls.level_start_weeks[greatest(1, v_level - (w - v_last - 1 - p_ls.grace_weeks))];
    end if;
    v_last := w;
    v_weeks := v_weeks + 1;
  end loop;
  select coalesce(max(i), 1) into v_level from pg_catalog.generate_subscripts(p_ls.level_start_weeks, 1) i where p_ls.level_start_weeks[i] <= v_eff;
  return pg_catalog.jsonb_build_object('level', v_level, 'name', p_ls.level_names[v_level], 'points', p_ls.level_points[v_level],
                                       'effective_weeks', v_eff, 'active_weeks', v_weeks, 'week', v_now, 'settings_version', p_ls.version);
end;
$$;
revoke all on function sim.loyalty_live_level(sim.loyalty_live_settings, sim.loyalty_configs, uuid, uuid, timestamptz) from public, anon, authenticated;
comment on function sim.loyalty_live_level(sim.loyalty_live_settings, sim.loyalty_configs, uuid, uuid, timestamptz) is 'SP-PRODUCT-005I: the viewer and creator relationship level for a qualified view (the shadow engine''s progression, sim.shadow_run, on the live awards): active weeks from the pair''s earlier issued or held awards (earlier Clique loyalty awards included), grace, gradual decay; the level''s points per view.';

-- The view ring: in the lookback window the viewer's earning views go to at most ring_max_accounts - 1 creators, there
-- are at least ring_min_views of them (this one included), and every one of those creators earned at least
-- ring_min_return_views views of the viewer's own posts in the same window (reciprocal for one creator, clustered for
-- several). Null when there is no ring. Evidence for the founder only.
create function sim.loyalty_live_ring(p_ls sim.loyalty_live_settings, p_member uuid, p_creator uuid, p_at timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := p_at - pg_catalog.make_interval(days => p_ls.ring_lookback_days);
  v_creators uuid[];
  v_views integer;
  v_back jsonb;
begin
  select pg_catalog.array_agg(distinct a.creator_id), count(*) + 1
  into v_creators, v_views
  from sim.loyalty_awards a
  where a.member_id = p_member and a.outcome <> 'not_awarded' and a.creator_id is not null
    and a.qualified_at > v_from and a.qualified_at <= p_at;
  v_creators := array(select distinct x from unnest(coalesce(v_creators, '{}'::uuid[]) || p_creator) x);
  if v_views < p_ls.ring_min_views or pg_catalog.cardinality(v_creators) > p_ls.ring_max_accounts - 1 then
    return null;
  end if;
  select pg_catalog.jsonb_object_agg(c::text, (select count(*) from sim.loyalty_awards b
                                               where b.member_id = c and b.creator_id = p_member and b.outcome <> 'not_awarded'
                                                 and b.qualified_at > v_from and b.qualified_at <= p_at))
  into v_back
  from unnest(v_creators) c;
  if exists (select 1 from pg_catalog.jsonb_each_text(v_back) e where e.value::integer < p_ls.ring_min_return_views) then
    return null;
  end if;
  return pg_catalog.jsonb_build_object('kind', case when pg_catalog.cardinality(v_creators) = 1 then 'reciprocal' else 'cluster' end,
                                       'accounts', pg_catalog.cardinality(v_creators) + 1, 'views', v_views, 'views_back', v_back,
                                       'from', v_from, 'to', p_at, 'settings_version', p_ls.version);
end;
$$;
revoke all on function sim.loyalty_live_ring(sim.loyalty_live_settings, uuid, uuid, timestamptz) from public, anon, authenticated;
comment on function sim.loyalty_live_ring(sim.loyalty_live_settings, uuid, uuid, timestamptz) is 'SP-PRODUCT-005I: the view ring signal (reciprocal or clustered viewing among a small set of accounts in the lookback window), with its evidence, or null. Under live_points it holds the award for the founder''s review.';

-- The creator side of a qualified view of p_post worth p_points to the viewer: an ordinary post pays its creator; a
-- reaction shares 50/50 with its original creator by the original's state now (future awards only).
create function sim.loyalty_live_attribution(p_ls sim.loyalty_live_settings, p_viewer uuid, p_creator uuid, p_post uuid, p_points integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_side integer := pg_catalog.floor(p_points * p_ls.creator_share)::integer;
  v_half integer;
  r social.reactions%rowtype;
  o social.posts%rowtype;
  v_state text;
begin
  select * into r from social.reactions x where x.post_id = p_post;
  if not found then
    return pg_catalog.jsonb_build_object('attribution', 'post', 'creator_side', v_side, 'creator_points', v_side,
                                         'original_points', 0, 'withheld_points', 0);
  end if;
  v_half := v_side / 2;
  if r.original_post_id is not null then
    select * into o from social.posts p where p.id = r.original_post_id;
  end if;
  v_state := case
    when not exists (select 1 from auth.users u where u.id = r.original_creator_id) then 'original_account_deleted'
    when o.id is null then 'original_deleted'
    when o.hidden_at is not null then 'original_removed_by_moderation'
    when o.deleted_at is not null then 'original_deleted'
    when r.original_creator_id = p_viewer then 'viewer_is_original_creator'
    when exists (select 1 from sim.loyalty_review_signals s join sim.loyalty_signal_resolutions x on x.signal_id = s.id
                 where x.outcome = 'confirmed' and (s.member_id = r.original_creator_id or s.creator_id = r.original_creator_id)) then 'original_integrity_confirmed'
    else 'reaction_active' end;
  return pg_catalog.jsonb_build_object(
    'attribution', v_state, 'creator_side', v_side, 'original_creator', r.original_creator_id, 'original_post', r.original_post_id,
    'creator_points', case when v_state in ('original_deleted', 'original_account_deleted') then v_side else v_side - v_half end,
    'original_points', case when v_state = 'reaction_active' then v_half else 0 end,
    'withheld_points', case when v_state in ('original_removed_by_moderation', 'viewer_is_original_creator', 'original_integrity_confirmed') then v_half else 0 end,
    'withheld_reason', case when v_state in ('original_removed_by_moderation', 'viewer_is_original_creator', 'original_integrity_confirmed') then v_state end);
end;
$$;
revoke all on function sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer) from public, anon, authenticated;
comment on function sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer) is 'SP-PRODUCT-005I: how the creator side of one qualified view is attributed, from the state now: an ordinary post (all to its creator); a reaction with its original active (50/50), voluntarily deleted or erased (0/100), its account deleted (0/100), removed by moderation (the original''s 50 withheld), viewed by the original creator or with a confirmed finding about them (the original''s 50 withheld).';

-- Records the creator side of a live award: the ledger rows (in the award's state: recognized, or pending_review
-- with it) and the decision in sim.loyalty_live_shares.
create function sim.loyalty_live_record(p_award sim.loyalty_awards, p_ls sim.loyalty_live_settings, p_level jsonb, p_attr jsonb, p_ring jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text := case when p_award.outcome = 'pending_review' then 'pending_review' else 'recognized' end;
  v_reaction boolean := p_attr ->> 'attribution' <> 'post';
  v_creator_points integer := (p_attr ->> 'creator_points')::integer;
  v_original_points integer := (p_attr ->> 'original_points')::integer;
  v_original uuid := (p_attr ->> 'original_creator')::uuid;
begin
  if p_award.outcome = 'not_awarded' then
    return;
  end if;
  if v_creator_points > 0 and p_award.creator_id is not null then
    insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id)
    values (p_award.creator_id, p_award.id, case when v_reaction then 'reaction_share' else 'creator_share' end, v_status,
            v_creator_points, p_award.config_version,
            'loyalty:' || p_award.id || ':' || case when v_reaction then 'reaction_share' else 'creator_share' end,
            p_award.creator_id, p_award.canonical_post_id);
  end if;
  if v_original_points > 0 and v_original is not null then
    insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id)
    values (v_original, p_award.id, 'creator_share', v_status, v_original_points, p_award.config_version,
            'loyalty:' || p_award.id || ':creator_share', p_award.creator_id, p_award.canonical_post_id);
  end if;
  insert into sim.loyalty_live_shares (award_id, viewer_id, post_id, creator_id, level, level_name, view_points, creator_side, attribution,
                                       original_creator_id, original_post_id, creator_points, original_points, withheld_points,
                                       withheld_reason, viewer_class, creator_class, original_class, settings_version, ring)
  values (p_award.id, p_award.member_id, p_award.post_id, p_award.creator_id, (p_level ->> 'level')::smallint, p_level ->> 'name',
          p_award.base_points, (p_attr ->> 'creator_side')::integer, p_attr ->> 'attribution',
          case when exists (select 1 from auth.users u where u.id = v_original) then v_original end, (p_attr ->> 'original_post')::uuid,
          v_creator_points, v_original_points, (p_attr ->> 'withheld_points')::integer, p_attr ->> 'withheld_reason',
          analytics.class_for(p_award.member_id), analytics.class_for(p_award.creator_id),
          case when v_original is not null then analytics.class_for(v_original) end, p_ls.version, p_ring);
end;
$$;
revoke all on function sim.loyalty_live_record(sim.loyalty_awards, sim.loyalty_live_settings, jsonb, jsonb, jsonb) from public, anon, authenticated;
comment on function sim.loyalty_live_record(sim.loyalty_awards, sim.loyalty_live_settings, jsonb, jsonb, jsonb) is 'SP-PRODUCT-005I: writes the creator side of one live_points award (creator_share or reaction_share to the post''s creator, creator_share to an active original''s creator), in the award''s own state, once (source keys), and records the decision with the account classes in sim.loyalty_live_shares.';

-- ---------------------------------------------------------------------------
-- 4. The award path (20270113000000, with the PTS-2 integrity evaluation it calls) with the live_points branches, the
--    hold expiry that leaves view ring holds to the founder, the reconciliation that counts the creator side, and
--    Points activity's explanation of the creator side. Off: each answers exactly as before.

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
  v_integrity jsonb;
  v_class text;
  -- SP-PRODUCT-005I (20270129300000): the live_points extension, read once per award.
  v_live boolean := false;
  v_ls sim.loyalty_live_settings;
  v_level jsonb;
  v_ring jsonb;
  v_attr jsonb;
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
    if v_live then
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
  if v_live and v_reason is null then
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
  if v_live and v_outcome <> 'not_awarded' then
    v_attr := sim.loyalty_live_attribution(v_ls, p_member, v_creator, p_post, v_base);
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
      values (p_member, v_award.id, 'base', case when v_outcome = 'pending_review' then 'pending_review' else 'recognized' end,
              v_base, v_cfg.version, 'loyalty:' || v_award.id || ':base', v_creator, v_canon);
    end if;
    if v_bonus > 0 then
      insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id)
      values (p_member, v_award.id, 'bonus', case when v_outcome = 'pending_review' then 'pending_review' else 'recognized' end,
              v_bonus, v_cfg.version, 'loyalty:' || v_award.id || ':bonus', v_creator, v_canon);
    end if;
  end if;
  if v_live and v_outcome <> 'not_awarded' then
    perform sim.loyalty_live_record(v_award, v_ls, v_level, v_attr, v_ring);
  end if;
  return sim.loyalty_award_answer(v_award, false);
end;
$$;
comment on function sim.loyalty_award(uuid, uuid) is 'SP-MVP-EXT-001 C2: awards loyalty points for one server-confirmed qualified view (stream C) once per member and canonical post, under the configuration in force. Refuses (records nothing) while clique_loyalty is off, rewards are paused or terms are outstanding. Never reads intel, taxonomy or focus. Since 20270113000000: the weekly bonus rests only on consistency established by earlier qualified readings, the emergency controls apply until their review date, and the member''s overdue review holds are resolved first. SP-PRODUCT-005I (20270129300000): with live_points on, the relationship level''s points (sim.loyalty_live_level) replace base and bonus, a view ring holds the award for the founder''s review, and the creator side is recorded with the award (sim.loyalty_live_attribution, sim.loyalty_live_record); off, exactly as before.';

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
revoke all on function sim.loyalty_expire_holds(uuid) from public, anon, authenticated;
comment on function sim.loyalty_expire_holds(uuid) is 'Server step (a member''s awards, or every member''s with null): a review hold past its due date that nobody decided is released when no finding was confirmed and declined when one was, as ledger rows with the engine as actor (the same source key as a founder decision, so it happens once). Runs on each award for the member and from the scheduled step (scripts/db/schedule-loyalty-holds.sql, not scheduled anywhere by this migration). Since 20270129300000 a hold for a view ring (live_points) is never released or declined by its due date: only the founder decides it (app_founder_loyalty_resolve_hold).';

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
  v_shown bigint := 0;
  v_legacy bigint := 0;
  v_loyalty bigint := 0;
  r record;
  b jsonb;
  v_l bigint;
  v_y bigint;
  v_act bigint;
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
    select coalesce(sum((a ->> 'points')::bigint) filter (where (a ->> 'counts_in_balance')::boolean), 0)
    into v_act from pg_catalog.jsonb_array_elements(sim.loyalty_points_activity(r.m, null, 100000)) a;
    v_shown := v_shown + (b ->> 'balance')::bigint;
    v_legacy := v_legacy + v_l;
    v_loyalty := v_loyalty + v_y;
    if (b ->> 'balance')::bigint <> v_l + v_y or v_act <> v_l + v_y
       or (b #>> '{sources,0,confirmed}')::bigint <> v_l or (b #>> '{sources,1,confirmed}')::bigint <> v_y
       or (b ->> 'redeemable')::boolean then
      v_fail := v_fail || pg_catalog.jsonb_build_object('check', 'balance', 'member', r.m, 'shown', b ->> 'balance',
                                                        'legacy', v_l, 'loyalty', v_y, 'activity', v_act);
    end if;
  end loop;
  -- SP-PRODUCT-005I (20270129300000): an award's issued points include its creator side (sim.loyalty_live_shares).
  for r in select a.id, a.base_points + a.bonus_points
                        + coalesce((select s.creator_points + s.original_points from sim.loyalty_live_shares s where s.award_id = a.id), 0) as issued,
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
    'displayed_total', v_shown, 'legacy_total', v_legacy, 'loyalty_total', v_loyalty,
    'failures', v_fail, 'checked_at', pg_catalog.now(),
    'note', 'Every confirmed entry of each ledger is counted once; pending and settled legacy points are not in the balance; nothing is converted or repriced; simulated, never redeemable.');
end;
$$;
revoke all on function sim.loyalty_reconcile() from public, anon, authenticated;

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
revoke all on function sim.loyalty_points_activity(uuid, timestamptz, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Zero CP for everything but qualified views and referrals while live_points is on; a referral is exactly 10 CP.
--    The legacy ledger already stops content and engagement issuance once the handover is recorded
--    (sim.legacy_content_stopped); this guard makes it hold whatever the handover state: a new legacy entry for a
--    like, save, comment, repost, share, open, preview, follow, Clique add, video completion, original post or a
--    separate referral recognition is not written. A referral (qualified or own audience) is written at exactly
--    10 CP; its key 'referral:<joiner>' is unique, so it is awarded once. The founder's feedback recognition and
--    every decision on an existing entry (reverses set) pass unchanged. No milestone exists in the live engine.

create function sim.loyalty_live_legacy_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not ops.feature_on('live_points') or new.reverses is not null then
    return new;
  end if;
  if new.action in ('qualified_referral', 'own_audience_referral') then
    if new.points > 0 then
      new.points := 10;
    end if;
    return new;
  end if;
  if new.action = 'feedback_recognition' then
    return new;
  end if;
  return null;
end;
$$;
revoke all on function sim.loyalty_live_legacy_guard() from public, anon, authenticated, service_role;
comment on function sim.loyalty_live_legacy_guard() is 'SP-PRODUCT-005I (20270129300000): before insert on sim.points_ledger, only while live_points is on: a referral is written at exactly 10 CP (once: its unique key); the founder''s feedback recognition and decisions on existing entries pass; any other new legacy issuance (likes, saves, comments, reposts, shares, opens, previews, follows, video completions, original posts, a separate referral recognition) is not written. Off: every row passes unchanged.';
create trigger points_ledger_live_points before insert on sim.points_ledger
for each row execute function sim.loyalty_live_legacy_guard();

-- ---------------------------------------------------------------------------
-- 6. Founder reporting (owner only): a member's confirmed points by source, and the live engine by account class.

create function sim.loyalty_live_sources(p_member uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with loyal as (
    select l.earning_source as source, l.points from sim.loyalty_ledger l
    where l.member_id = p_member and l.reverses is null and l.points > 0 and sim.loyalty_entry_state(l.id) in ('recognized', 'approved')),
  legacy as (
    select case when l.action in ('qualified_referral', 'own_audience_referral') then 'referral' else 'earlier_' || l.action end as source, l.points
    from sim.points_ledger l
    where l.member_id = p_member and l.reverses is null and l.points > 0 and sim.award_state(l.id) in ('recognized', 'approved'))
  select pg_catalog.jsonb_build_object(
    'member', p_member, 'class', analytics.class_for(p_member),
    'confirmed', coalesce((select pg_catalog.jsonb_object_agg(x.source, x.points) from (
                   select u.source, sum(u.points)::bigint as points from (select * from loyal union all select * from legacy) u group by u.source) x), '{}'::jsonb),
    'pending', (select coalesce(sum(l.points), 0)::bigint from sim.loyalty_ledger l
                where l.member_id = p_member and l.reverses is null and sim.loyalty_entry_state(l.id) = 'pending_review'),
    'qualification_threshold', (select s.qualification_threshold from sim.loyalty_live_settings s where s.id),
    'threshold_provisional', (select s.threshold_provisional from sim.loyalty_live_settings s where s.id),
    'redeemable', false, 'valuation', 'none');
$$;
revoke all on function sim.loyalty_live_sources(uuid) from public, anon, authenticated, service_role;
comment on function sim.loyalty_live_sources(uuid) is 'SP-PRODUCT-005I (20270129300000), owner only: a member''s confirmed points by source (view, creator_share, reaction_share, referral, and earlier legacy actions as earlier_<action>), pending points, the account class, and the provisional qualification threshold. Never redeemable, no valuation.';

create function sim.loyalty_live_report(p_days integer default 28)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with s as (
    select x.*, a.outcome, sim.loyalty_award_state(a.id) as state from sim.loyalty_live_shares x join sim.loyalty_awards a on a.id = x.award_id
    where x.created_at > pg_catalog.now() - pg_catalog.make_interval(days => greatest(1, least(coalesce(p_days, 28), 3660))))
  select pg_catalog.jsonb_build_object(
    'days', p_days, 'switch_on', ops.feature_on('live_points'),
    'settings', (select pg_catalog.to_jsonb(t) from sim.loyalty_live_settings t where t.id),
    'by_viewer_class', coalesce((select pg_catalog.jsonb_object_agg(g.c, g.j) from (
        select s.viewer_class as c, pg_catalog.jsonb_build_object(
                 'awards', count(*), 'view_points', sum(s.view_points), 'creator_points', sum(s.creator_points),
                 'original_points', sum(s.original_points), 'withheld_points', sum(s.withheld_points),
                 'ring_holds', count(*) filter (where s.ring is not null), 'pending', count(*) filter (where s.state = 'pending_review')) as j
        from s group by s.viewer_class) g), '{}'::jsonb),
    'by_creator_class', coalesce((select pg_catalog.jsonb_object_agg(g.c, g.j) from (
        select coalesce(s.creator_class, 'deleted') as c, pg_catalog.jsonb_build_object(
                 'awards', count(*), 'creator_points', sum(s.creator_points)) as j
        from s group by 1) g), '{}'::jsonb),
    'by_level', coalesce((select pg_catalog.jsonb_object_agg(g.n, g.c) from (select s.level_name as n, count(*) as c from s group by 1) g), '{}'::jsonb),
    'by_attribution', coalesce((select pg_catalog.jsonb_object_agg(g.a, g.c) from (select s.attribution as a, count(*) as c from s group by 1) g), '{}'::jsonb),
    'open_ring_holds', (select count(*) from sim.loyalty_awards a
                        where a.outcome = 'pending_review' and 'view_ring' = any (a.hold_reasons) and sim.loyalty_award_state(a.id) = 'pending_review'),
    'note', 'Simulated Connection Points; nothing is redeemable or paid. Founder, test and simulated (sample or synthetic) accounts are their own classes.');
$$;
revoke all on function sim.loyalty_live_report(integer) from public, anon, authenticated, service_role;
comment on function sim.loyalty_live_report(integer) is 'SP-PRODUCT-005I (20270129300000), owner only: the live_points engine over the last p_days: awards, view points, creator side paid and withheld, view ring holds and pending awards by the viewer''s account class (founder, test, simulated, actual), creator side by the creator''s class, by level and by attribution; the open view ring holds; the configuration.';
