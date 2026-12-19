-- Staging only: undoes 20270130000000 (SP-PRODUCT-005I revised Connection Points engine). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-sp005-revised-engine-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp005-revised-engine.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP005 REVISED ENGINE' -f ...
--
-- The everyday way back is the switch: live_points off, and every award, balance and history answers exactly as before
-- (loyalty-eb2-a; the revised engine's earlier entries stay in the one balance). This removes the migration: puts back
-- sim.loyalty_award, sim.loyalty_expire_holds, sim.loyalty_reconcile and sim.loyalty_points_activity exactly as
-- 20270129300000 wrote them, sim.loyalty_points and sim.loyalty_points_balance exactly as 20270110000000 wrote them,
-- sim.split_journey_entries, sim.split_journey_sources, sim.split_journey_achievements and sim.champions_refresh exactly
-- as 20270129400000 wrote them and sim.champions_counted_entries exactly as 20270126500000 wrote it (with their comments
-- and grants); drops the revised engine's functions, the two member views
-- (app_my_connections, app_my_qualification), its configuration, record, closed cluster flag and review alert tables;
-- puts the earning source column and the component rule back as 20270129300000 defined them; turns the ledger and award
-- amounts back into whole numbers (integer); and removes the migration record. Every member, post, reaction, award,
-- ledger row, shadow entry and switch is kept as it is.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, live_points is on,
-- the revised engine recorded anything (an award, a configuration change, a closed cluster flag, a review alert, a
-- ledger row of its components, or a fractional amount), or another function uses an object of the migration.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP005 REVISED ENGINE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP005 REVISED ENGINE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130000000')
     or to_regclass('sim.loyalty_cp_settings') is null or to_regclass('sim.loyalty_cp_setting_events') is null
     or to_regclass('sim.loyalty_cp_awards') is null
     or to_regclass('sim.loyalty_cp_cluster_flags') is null or to_regclass('sim.loyalty_cp_alerts') is null
     or to_regprocedure('ops.set_loyalty_cp_settings(text, text, jsonb)') is null
     or to_regprocedure('ops.clear_loyalty_cp_cluster_flag(text, uuid, text)') is null
     or to_regprocedure('sim.loyalty_cp_source_category(text)') is null
     or to_regprocedure('public.app_my_connections()') is null or to_regprocedure('public.app_my_qualification()') is null
     or to_regprocedure('sim.loyalty_cp_record(sim.loyalty_awards, sim.loyalty_cp_settings, jsonb, jsonb, jsonb, jsonb, bigint, bigint)') is null
     or position('sim.loyalty_cp_record' in pg_get_functiondef('sim.loyalty_award(uuid, uuid)'::regprocedure)) = 0
     or not exists (select 1 from pg_constraint where conrelid = 'sim.loyalty_ledger'::regclass and conname = 'loyalty_ledger_points_exact')
     or (select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'sim.loyalty_ledger'::regclass and attname = 'points') <> 'numeric' then
    raise exception 'refused: expected objects are missing (20270130000000 SP-PRODUCT-005I revised engine), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270130000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('live_points') then
    raise exception 'refused, nothing changed: live_points is on (turn it off first)';
  end if;
  if exists (select 1 from sim.loyalty_cp_awards) or exists (select 1 from sim.loyalty_cp_setting_events)
     or exists (select 1 from sim.loyalty_cp_cluster_flags) or exists (select 1 from sim.loyalty_cp_alerts)
     or exists (select 1 from sim.loyalty_ledger where component in ('supporter', 'creator', 'reaction_original_share', 'reaction_author_share'))
     or exists (select 1 from sim.loyalty_ledger where points <> trunc(points))
     or exists (select 1 from sim.loyalty_awards where base_points <> trunc(base_points)) then
    raise exception 'refused, nothing changed: the revised engine recorded an award, a configuration change, a cluster flag, an alert, a ledger row or a fractional amount (its records are part of the one balance; keep the migration and turn live_points off instead)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and not (n.nspname = 'sim' and p.proname like 'loyalty\_cp\_%')
      and not (n.nspname = 'ops' and p.proname in ('set_loyalty_cp_settings', 'clear_loyalty_cp_cluster_flag'))
      and not (n.nspname = 'public' and p.proname in ('app_my_connections', 'app_my_qualification'))
      and p.oid not in ('sim.loyalty_award(uuid, uuid)'::regprocedure, 'sim.loyalty_expire_holds(uuid)'::regprocedure,
                        'sim.loyalty_reconcile()'::regprocedure, 'sim.loyalty_points_activity(uuid, timestamptz, integer)'::regprocedure,
                        'sim.split_journey_entries(uuid)'::regprocedure, 'sim.split_journey_sources(uuid)'::regprocedure,
                        'sim.split_journey_achievements(uuid)'::regprocedure, 'sim.champions_counted_entries(timestamptz)'::regprocedure,
                        'sim.champions_refresh()'::regprocedure)
      and p.prosrc ~ '(loyalty_cp_|app_my_connections|app_my_qualification)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270130000000';
  end if;
end $$;

lock table sim.loyalty_awards, sim.loyalty_ledger in access exclusive mode;


-- sim.loyalty_award, sim.loyalty_expire_holds, sim.loyalty_reconcile and sim.loyalty_points_activity exactly as
-- 20270129300000 wrote them (source, and the comments it left).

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
comment on function sim.loyalty_reconcile() is null;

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

-- sim.loyalty_points and sim.loyalty_points_balance exactly as 20270110000000 wrote them (whole numbers).

drop function sim.loyalty_points(uuid);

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
    'balance', v_legacy.confirmed + v_loyalty.available,
    'pending', v_legacy.pending + v_loyalty.pending,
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
comment on function sim.loyalty_points_balance(uuid) is null;


-- The split journey's entries, sources and achievements exactly as 20270129400000 wrote them.

drop function sim.split_journey_entries(uuid);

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
    ('feedback_recognition', 'Feedback recognition', 'other', 7), ('legacy', 'Earlier rules', 'other', 8)),
  t as (select e.source, sum(e.points)::bigint as points from sim.split_journey_entries(p_member) e group by e.source)
  select pg_catalog.jsonb_build_object('sources', coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('key', k.source, 'label', k.label, 'side', k.side, 'points', t.points) order by k.ord)
    from k join t on t.source = k.source where t.points > 0), '[]'::jsonb));
$$;
comment on function sim.split_journey_sources(uuid) is 'SP-PRODUCT-005D (20270129400000): { sources: [{key, label, side, points}] }, confirmed points only, sources with points only. Server use only.';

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


-- sim.champions_counted_entries exactly as 20270126500000 wrote it, and sim.champions_refresh exactly as 20270129400000
-- wrote it.

drop function sim.champions_counted_entries(timestamptz);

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


-- The revised engine's functions, member views, configuration, record, flags and alerts.
drop function public.app_my_qualification();
drop function public.app_my_connections();
drop function sim.loyalty_cp_pool_simulation(timestamptz, timestamptz, numeric);
drop function sim.loyalty_cp_risk_report(integer);
drop function sim.loyalty_cp_reconcile(timestamptz, timestamptz);
drop function sim.loyalty_cp_leaderboard_totals(timestamptz);
drop function sim.loyalty_cp_category_totals(uuid, timestamptz);
drop function sim.loyalty_cp_source_category(text);
drop function sim.loyalty_cp_qualification(uuid);
drop function sim.loyalty_cp_record(sim.loyalty_awards, sim.loyalty_cp_settings, jsonb, jsonb, jsonb, jsonb, bigint, bigint);
drop function sim.loyalty_cp_issuance(sim.loyalty_cp_settings, uuid, uuid, timestamptz);
drop function ops.clear_loyalty_cp_cluster_flag(text, uuid, text);
drop function sim.loyalty_cp_cluster_check(sim.loyalty_cp_settings, uuid, uuid, timestamptz);
drop function sim.loyalty_cp_cluster_eval(sim.loyalty_cp_settings, uuid, timestamptz);
drop function sim.loyalty_cp_split(jsonb, bigint);
drop function sim.loyalty_cp_relationship(sim.loyalty_cp_settings, uuid, uuid, timestamptz);
drop function sim.loyalty_cp_creator_days(sim.loyalty_cp_settings, uuid, timestamptz, timestamptz);
drop function sim.loyalty_cp_engagements(sim.loyalty_cp_settings, uuid, uuid, timestamptz);
drop function sim.loyalty_cp_period_start(sim.loyalty_cp_settings, timestamptz, integer);
drop function sim.loyalty_cp_period(sim.loyalty_cp_settings, timestamptz, timestamptz);
drop function sim.loyalty_cp_in_force();
drop function sim.loyalty_cp_settings_version(integer);
drop function sim.loyalty_cp_settings_current();
drop function ops.set_loyalty_cp_settings(text, text, jsonb);
drop table sim.loyalty_cp_alerts;
drop table sim.loyalty_cp_cluster_flags;
drop table sim.loyalty_cp_awards;
drop table sim.loyalty_cp_setting_events;
drop table sim.loyalty_cp_settings;
drop index sim.loyalty_awards_member_time;

-- The earning source and the component rule exactly as 20270129300000 defined them.
alter table sim.loyalty_ledger drop column earning_source;
alter table sim.loyalty_ledger drop constraint loyalty_ledger_component_check;
alter table sim.loyalty_ledger add constraint loyalty_ledger_component_check
  check (component in ('base', 'bonus', 'creator_share', 'reaction_share'));
alter table sim.loyalty_ledger
  add column earning_source text generated always as (
    case component when 'creator_share' then 'creator_share' when 'reaction_share' then 'reaction_share' else 'view' end) stored;
comment on column sim.loyalty_ledger.earning_source is 'SP-PRODUCT-005I (20270129300000): where the points come from, derived from the component (never written): view (base and bonus: the member''s own qualified view, including earlier Boost and Boost Plus), creator_share (the creator side of a qualified view of the member''s post, or the original creator''s share of a reaction to it) or reaction_share (the reaction author''s share). Referral points are in the legacy ledger (action qualified_referral or own_audience_referral).';

-- Whole numbers again (every amount is whole: checked above), exactly as 20270110000000 defined the columns.
alter table sim.loyalty_ledger drop constraint loyalty_ledger_points_exact;
alter table sim.loyalty_awards drop constraint loyalty_awards_base_exact;
alter table sim.loyalty_ledger alter column points type integer using points::integer;
alter table sim.loyalty_awards alter column base_points type integer using base_points::integer;
comment on column sim.loyalty_ledger.points is null;
-- The checks on those columns exactly as written before (a type change rewrites their expressions with casts).
alter table sim.loyalty_awards drop constraint loyalty_awards_base_points_check;
alter table sim.loyalty_awards add constraint loyalty_awards_base_points_check CHECK ((base_points >= 0));
alter table sim.loyalty_awards drop constraint loyalty_awards_outcome;
alter table sim.loyalty_awards add constraint loyalty_awards_outcome
  CHECK ((((outcome = 'issued'::text) AND (reason IS NULL) AND ((base_points + bonus_points) > 0)) OR ((outcome = 'pending_review'::text) AND (reason = 'pending_review'::text) AND ((base_points + bonus_points) > 0)) OR ((outcome = 'not_awarded'::text) AND (reason IS NOT NULL) AND (reason <> 'pending_review'::text) AND (base_points = 0) AND (bonus_points = 0) AND (NOT bonus_slot))));
alter table sim.loyalty_ledger drop constraint loyalty_ledger_shape;
alter table sim.loyalty_ledger add constraint loyalty_ledger_shape
  CHECK ((((reverses IS NULL) AND (status = ANY (ARRAY['recognized'::text, 'pending_review'::text])) AND (points > 0)) OR ((reverses IS NOT NULL) AND (status = 'approved'::text) AND (points = 0)) OR ((reverses IS NOT NULL) AND (status = ANY (ARRAY['rejected'::text, 'reversal'::text])) AND (points < 0)) OR ((reverses IS NOT NULL) AND (status = 'recognized'::text) AND (points > 0))));
drop function sim.loyalty_cp_points(bigint);

delete from supabase_migrations.schema_migrations where version = '20270130000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the SP-PRODUCT-005I revised engine is removed (the loyalty award, holds, reconciliation, activity, balance, split journey and Champions functions are as before it; the ledger and award amounts are whole numbers again); every member, post, reaction, award, ledger row, shadow entry and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
