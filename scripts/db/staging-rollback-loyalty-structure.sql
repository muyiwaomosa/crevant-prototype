-- Staging only: undoes 20270113000000 (SP-MVP-EXT-001 round 3 stream L: the
-- loyalty structure and integrity governance on the C2 engine). Never run it
-- against a Production project. Tested locally by
-- scripts/db/rollback-loyalty-structure-test.sh (called by rollback-test.sh,
-- newest first).
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-loyalty-structure.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING LOYALTY STRUCTURE' -f ...
--
-- Drops the triggers, functions, tables, columns and constraint it added (the
-- candidate and fallback designations, the authority record and delegations,
-- the emergency review date, the guarded safety exceptions, the hold expiry,
-- the strict progress) and restores, exactly as 20270110000000 defined them,
-- the five C2 functions it replaced: sim.loyalty_slot, sim.loyalty_progress,
-- sim.loyalty_award, public.app_loyalty_summary and
-- public.app_founder_loyalty_overview. Removes the migration record. The C2
-- engine, its configurations and the legacy ledger are otherwise untouched,
-- so the C2 rollback check then passes.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, any control change, award, ledger entry or
-- delegation is recorded, the designations or configurations were changed,
-- an emergency review date is set, or another function uses an object of
-- 20270113000000.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  own text[] := array[
    'sim.loyalty_actor_authority(text, text)', 'ops.set_loyalty_delegate(text, text, text, integer, text)',
    'ops.set_loyalty_delegate_revoked(text, text, text)', 'sim.loyalty_emergency_effective()', 'sim.loyalty_control_authority()',
    'sim.loyalty_control_guard()', 'ops.set_loyalty_emergency_until(text, text, boolean, boolean, integer, integer, timestamptz)',
    'ops.set_loyalty_candidate_in_force(text, text, text)', 'ops.set_loyalty_fallback_in_force(text, text)', 'sim.loyalty_candidate_guard()',
    'sim.loyalty_creator_side_safety(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz)',
    'sim.loyalty_member_safety_act(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz)',
    'sim.loyalty_safety_exempt(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz)',
    'sim.loyalty_qualification_counts(uuid, uuid)', 'sim.loyalty_progress_at(sim.loyalty_configs, uuid, uuid, timestamptz, boolean)',
    'sim.loyalty_expire_holds(uuid)'];
  replaced text[] := array[
    'sim.loyalty_slot(sim.loyalty_configs, uuid, uuid, timestamptz)', 'sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz)',
    'sim.loyalty_award(uuid, uuid)', 'public.app_loyalty_summary()', 'public.app_founder_loyalty_overview(timestamptz, timestamptz)'];
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING LOYALTY STRUCTURE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING LOYALTY STRUCTURE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270113000000')
     or to_regclass('sim.loyalty_config_roles') is null or to_regclass('sim.loyalty_authority_events') is null
     or exists (select 1 from unnest(own || replaced) x where to_regprocedure(x) is null)
     or not exists (select 1 from pg_constraint where conname = 'loyalty_configs_never_alone')
     or not exists (select 1 from pg_attribute where attrelid = 'sim.loyalty_emergency'::regclass and attname = 'review_by' and not attisdropped)
     or not exists (select 1 from pg_trigger where tgrelid = 'sim.loyalty_control_events'::regclass and tgname = 'loyalty_control_events_authority') then
    raise exception 'refused: expected objects are missing (20270113000000 loyalty structure), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270113000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from sim.loyalty_control_events) or exists (select 1 from sim.loyalty_awards) or exists (select 1 from sim.loyalty_ledger) then
    raise exception 'refused, nothing changed: loyalty control changes, awards or ledger entries are recorded (they are kept)';
  end if;
  if exists (select 1 from sim.loyalty_authority_events where kind <> 'founder' or by_actor <> 'migration')
     or (select count(*) from sim.loyalty_authority_events) <> 1 then
    raise exception 'refused, nothing changed: a delegation or another founder actor is recorded (the authority record is kept)';
  end if;
  if (select count(*) from sim.loyalty_config_roles) <> 2 or exists (select 1 from sim.loyalty_config_roles where designated_by <> 'migration')
     or (select count(*) from sim.loyalty_configs) <> 2 or (select config_version from sim.loyalty_settings) <> 'loyalty-v0'
     or (select review_by is not null or max_days <> 14 from sim.loyalty_emergency) then
    raise exception 'refused, nothing changed: the designations, configurations, version in force or emergency review date were changed';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid not in (select to_regprocedure(x) from unnest(own || replaced) x)
               and p.prosrc ~ '(loyalty_progress_at|loyalty_actor_authority|set_loyalty_delegate|loyalty_emergency_effective|loyalty_control_authority|loyalty_control_guard|set_loyalty_emergency_until|set_loyalty_candidate_in_force|set_loyalty_fallback_in_force|loyalty_candidate_guard|loyalty_creator_side_safety|loyalty_member_safety_act|loyalty_safety_exempt|loyalty_qualification_counts|loyalty_expire_holds|loyalty_config_roles|loyalty_authority_events|loyalty_candidate_confirmed|safety_report_window_hours|safety_exempt_max|safety_exempt_window_days)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270113000000';
  end if;
end $$;

lock table sim.loyalty_configs, sim.loyalty_settings, sim.loyalty_emergency, sim.loyalty_control_events in access exclusive mode;

drop trigger loyalty_control_events_candidate on sim.loyalty_control_events;
drop trigger loyalty_control_events_authority on sim.loyalty_control_events;
drop trigger loyalty_settings_guard on sim.loyalty_settings;
drop trigger loyalty_emergency_guard on sim.loyalty_emergency;

-- The five C2 functions, exactly as 20270110000000 defined them (they call the new helpers, so they go first).

create or replace function sim.loyalty_slot(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_at timestamptz)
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

create or replace function sim.loyalty_progress(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_as_of timestamptz)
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
  v_seen timestamptz[];
  v_pauses timestamptz[] := '{}';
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
  -- When the member enjoyed anything at all (any creator): a period without any is time away.
  if p_cfg.member_absence_pause_periods is not null then
    v_seen := array(select q.qualified_at from sim.reading_qualifications q
                    where q.member_id = p_member and q.qualified_at >= v_first and q.qualified_at <= p_as_of);
  end if;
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
      elsif v_pe + v_window <= p_as_of and p_cfg.member_absence_pause_periods is not null
            and not exists (select 1 from unnest(v_seen) t where t >= v_ps and t < v_pe)
            and (select count(*) from unnest(v_pauses) x where x > v_ps - v_len * p_cfg.member_absence_pause_window_periods)
                < p_cfg.member_absence_pause_periods then
        -- Time away is paused: the member enjoyed nothing on Splitpost this period.
        v_pauses := v_pauses || v_ps;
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
    'misses_in_window', (select count(*) from unnest(v_misses) m where m > p_as_of - v_len * p_cfg.grace_window_periods),
    'paused_periods', pg_catalog.cardinality(v_pauses));
end;
$$;
revoke all on function sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz) from public, anon, authenticated;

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
  return sim.loyalty_award_answer(v_award, false);
end;
$$;
revoke all on function sim.loyalty_award(uuid, uuid) from public, anon, authenticated;
comment on function sim.loyalty_award(uuid, uuid) is 'SP-MVP-EXT-001 C2: awards loyalty points for one server-confirmed qualified view (stream C) once per member and canonical post, under the configuration in force. Refuses (records nothing) while clique_loyalty is off, rewards are paused or terms are outstanding. Never reads intel, taxonomy or focus.';

create or replace function public.app_loyalty_summary()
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
    -- Emergency controls, stated as they are: an earning pause is not a review and creates nothing pending.
    'earning_status', (select case when e.earning_paused then 'earning_paused' when e.bonus_paused then 'bonus_paused' else 'earning' end
                       from sim.loyalty_emergency e where e.id),
    'earning_status_explanation_key', (select case when e.earning_paused then 'earning_paused'
                                                   when e.bonus_paused then 'bonus_paused_still_earning_base' else 'earning' end
                                       from sim.loyalty_emergency e where e.id),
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

create or replace function public.app_founder_loyalty_overview(p_from timestamptz default null, p_to timestamptz default null)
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
    'integrity_classes', coalesce((select pg_catalog.jsonb_object_agg(x.k, x.n) from (
                select a.integrity_class as k, count(*) as n from sim.loyalty_awards a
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
                         'base', a.base_points, 'bonus', a.bonus_points, 'hold_reasons', a.hold_reasons,
                         'integrity', a.integrity, 'review_due_at', a.review_due_at) order by a.id)
                       from sim.loyalty_awards a where a.outcome = 'pending_review' and sim.loyalty_award_state(a.id) = 'pending_review'), '[]'::jsonb),
    'open_signals', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                         'signal', s.id, 'kind', s.kind, 'member', s.member_id, 'creator', s.creator_id, 'post', s.post_id, 'at', s.created_at)
                         order by s.id)
                       from sim.loyalty_review_signals s where not exists (select 1 from sim.loyalty_signal_resolutions r where r.signal_id = s.id)), '[]'::jsonb),
    'note', 'Simulated Connection Points: no monetary value, not redeemable. Values are illustrative until the founder approves a configuration.');
end;
$$;
comment on function public.app_founder_loyalty_overview(timestamptz, timestamptz) is 'Founder (SP-MVP-EXT-001 C2): the loyalty engine at a glance: switch, configuration in force (approved or not), emergency controls, awards by outcome and reason, base and bonus issued, issuance concentration, the review queue and open signals (default the last 30 days).';

comment on function sim.loyalty_slot(sim.loyalty_configs, uuid, uuid, timestamptz) is null;
comment on function sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz) is null;

drop function sim.loyalty_expire_holds(uuid);
drop function sim.loyalty_progress_at(sim.loyalty_configs, uuid, uuid, timestamptz, boolean);
drop function sim.loyalty_qualification_counts(uuid, uuid);
drop function sim.loyalty_safety_exempt(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz);
drop function sim.loyalty_member_safety_act(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz);
drop function sim.loyalty_creator_side_safety(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz);
drop function sim.loyalty_candidate_guard();
drop function ops.set_loyalty_fallback_in_force(text, text);
drop function ops.set_loyalty_candidate_in_force(text, text, text);
drop function ops.set_loyalty_emergency_until(text, text, boolean, boolean, integer, integer, timestamptz);
drop function sim.loyalty_control_guard();
drop function sim.loyalty_control_authority();
drop function sim.loyalty_emergency_effective();
drop function ops.set_loyalty_delegate_revoked(text, text, text);
drop function ops.set_loyalty_delegate(text, text, text, integer, text);
drop function sim.loyalty_actor_authority(text, text);

drop table sim.loyalty_authority_events;
drop table sim.loyalty_config_roles;
alter table sim.loyalty_emergency drop column review_by, drop column max_days;
alter table sim.loyalty_control_events drop column txid, drop column authority;
alter table sim.loyalty_configs drop constraint loyalty_configs_never_alone;
alter table sim.loyalty_configs drop column safety_report_window_hours, drop column safety_exempt_max, drop column safety_exempt_window_days;

delete from supabase_migrations.schema_migrations where version = '20270113000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the loyalty structure and governance are removed and the five C2 functions restored; the C2 engine, its configurations, every member, post and switch were kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
