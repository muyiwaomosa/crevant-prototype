-- Staging only: undoes 20261231800000 (SP-UX-002 migration M5, the pilot cap
-- configuration). Never run it against a Production project. Tested locally
-- by scripts/db/rollback-pilot-caps-config-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-pilot-caps-config.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PILOT CAPS CONFIG' -f ...
--
-- Restores sim.award (as 20261231300000 wrote it), sim.award_core (the award
-- rules as 20261230000000 wrote them), ops.set_economy_setting,
-- app_connection_progress and app_points_schedule (20261230000000),
-- app_boost_overview (20261231500000) and app_unrepost (20261202000000),
-- with their comments and privileges; restores the economy setting list;
-- removes the two cap settings and their guard, sim.unrewarded.points,
-- sim.connection_rules.repost_undo_reverses, the rule version setter and its
-- record, the repost reversal, the founder's eight observation functions and
-- their helpers, and the migration record. Every award, exclusion, reversal,
-- hold and setting change is kept.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, or anything was recorded under the migration
-- that removing it would lose (append-only history: fix forward instead): a
-- cap setting was ever changed, the active rule version was ever changed, a
-- rule version reverses reposts, or an exclusion recorded its would-be points.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING PILOT CAPS CONFIG' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING PILOT CAPS CONFIG';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231800000')
     or to_regclass('sim.rule_version_events') is null
     or to_regprocedure('sim.pilot_shadow(timestamp with time zone, timestamp with time zone)') is null
     or to_regprocedure('sim.reverse_repost(uuid, uuid)') is null
     or to_regprocedure('ops.set_rule_version(text, text, text)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'sim' and table_name = 'reward_settings' and column_name = 'aggregate_caps_enforced')
     or not exists (select 1 from information_schema.columns where table_schema = 'sim' and table_name = 'reward_settings' and column_name = 'creator_cap_enforced')
     or not exists (select 1 from information_schema.columns where table_schema = 'sim' and table_name = 'unrewarded' and column_name = 'points')
     or not exists (select 1 from information_schema.columns where table_schema = 'sim' and table_name = 'connection_rules' and column_name = 'repost_undo_reverses')
     or position('aggregate_caps_enforced' in (select prosrc from pg_proc where oid = 'sim.award_core(uuid, text, text, uuid, uuid)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20261231800000 pilot cap configuration), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231800000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
end $$;

lock table sim.reward_settings, sim.economy_events, sim.unrewarded, sim.connection_rules, sim.rule_version_events in share row exclusive mode;

do $$
begin
  if exists (select 1 from sim.economy_events where setting in ('aggregate_caps_enforced', 'creator_cap_enforced'))
     or exists (select 1 from sim.reward_settings where id and not (aggregate_caps_enforced and creator_cap_enforced)) then
    raise exception 'refused, nothing changed: a cap setting was changed here (its recorded history would be lost). Fix forward instead.';
  end if;
  if exists (select 1 from sim.rule_version_events) then
    raise exception 'refused, nothing changed: the active rule version was changed with ops.set_rule_version (its recorded history would be lost). Fix forward instead.';
  end if;
  if exists (select 1 from sim.connection_rules where repost_undo_reverses) then
    raise exception 'refused, nothing changed: a rule version reverses reposts on undo. Fix forward instead.';
  end if;
  if exists (select 1 from sim.unrewarded where points is not null) then
    raise exception 'refused, nothing changed: exclusions recorded their would-be points (they would be lost). Fix forward instead.';
  end if;
end $$;

\echo 'Checks passed. Removing the pilot cap configuration and the migration record.'

-- The founder's observation and its helpers.
drop function public.app_founder_pilot_caps(timestamptz, timestamptz);
drop function public.app_founder_creator_cap(timestamptz, timestamptz);
drop function public.app_founder_pilot_concentration(timestamptz, timestamptz);
drop function public.app_founder_time_to_qualify(timestamptz, timestamptz);
drop function public.app_founder_engagement_vs_issuance(timestamptz, timestamptz);
drop function public.app_founder_cohort_trends(timestamptz, timestamptz);
drop function public.app_founder_pilot_patterns(timestamptz, timestamptz);
drop function public.app_founder_pilot_operations(timestamptz, timestamptz);
drop function sim.pilot_shadow(timestamptz, timestamptz);
drop function sim.pilot_meta(timestamptz, timestamptz, text);
drop function sim.pilot_window(timestamptz, timestamptz);
drop function sim.pilot_events(timestamptz, timestamptz, boolean);
drop function sim.pilot_counted(uuid);
drop function sim.concentration(numeric[]);
drop function sim.counts_toward_qualification(bigint);
drop function sim.derived_award_points(uuid, uuid, text, text, timestamptz);
drop function sim.cap_enforced_at(text, timestamptz);

-- sim.award exactly as 20261231300000 wrote it (policy acceptance, then sim.award_core).
create or replace function sim.award(p_member uuid, p_action text, p_key text, p_creator uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if ops.policies_outstanding(p_member) then
    insert into sim.unrewarded (source_key, member_id, action, post_id, creator_id, reason, rule_version)
    values (p_key, p_member, p_action, p_post, p_creator, 'policies_not_accepted',
            coalesce((select s.rule_version from sim.reward_settings s where s.id), 'unknown'))
    on conflict (source_key) do nothing;
    return;
  end if;
  perform sim.award_core(p_member, p_action, p_key, p_creator, p_post);
end;
$$;
comment on function sim.award(uuid, text, text, uuid, uuid) is 'Every Connection Point passes here (20261231300000): a member with a required document version not yet accepted earns nothing (recorded as policies_not_accepted); otherwise sim.award_core applies the award rules.';
revoke all on function sim.award(uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- sim.award_core: the award rules exactly as 20261230000000 wrote them (renamed by 20261231300000).
create or replace function sim.award_core(p_member uuid, p_action text, p_key text, p_creator uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_set sim.reward_settings%rowtype;
  v_rule sim.point_rules%rowtype;
  v_conn sim.connection_rules%rowtype;
  v_unified boolean;
  v_since timestamptz;
  v_today integer;
  v_month integer;
  v_clique boolean := false;
  v_points integer;
  v_redeemable boolean;
  v_reason text;
  v_tracked boolean;
begin
  select * into v_set from sim.reward_settings where id;
  if v_set.paused or p_member is null then
    return;
  end if;
  select * into v_conn from sim.connection_rules c where c.version = v_set.rule_version;
  v_unified := v_set.unified_economy and v_conn.version is not null;
  -- One currency: the qualified referral is the one 20 CP award, and there is no separate recognition.
  if v_unified and p_action = 'qualified_referral_recognition' then
    return;
  end if;
  select * into v_rule from sim.point_rules r
  where r.version = v_set.rule_version
    and r.action = case when v_unified and p_action = 'qualified_referral' then 'qualified_referral_recognition' else p_action end;
  if not found or v_rule.points = 0 then
    return;
  end if;
  -- Never for your own content or yourself.
  if p_creator is not null and p_creator = p_member then
    return;
  end if;
  if exists (select 1 from sim.points_ledger l where l.source_key = p_key)
     or exists (select 1 from sim.unrewarded u where u.source_key = p_key) then
    return;
  end if;
  -- A share click earns nothing under a version that verifies shares, and only such a version knows verified shares.
  if p_action = 'external_share' and ((v_conn.version is not null and v_conn.share_requires_verification and p_key like 'share:%')
                                      or (v_conn.version is null and p_key like 'share-verified:%')) then
    return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:' || p_member::text, 0));
  -- SP-GAM versions name their day (America/Toronto); earlier versions keep the server day.
  v_since := case when v_conn.version is not null then sim.day_start(v_conn.time_zone) else pg_catalog.date_trunc('day', pg_catalog.now()) end;
  -- Contributions to posts are tracked (limits recorded, one reward per member, post and action).
  v_tracked := v_conn.version is not null and p_action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post');
  if v_tracked and p_post is not null
     and exists (select 1 from sim.points_ledger l where l.member_id = p_member and l.action = p_action and l.post_id = p_post and l.reverses is null) then
    -- Undo and redo, or a second comment on the same post, never earn again.
    return;
  end if;
  -- The recognition follows a reviewed referral, which had its own limit.
  if v_rule.daily_cap is not null and p_action <> 'qualified_referral_recognition' then
    select count(*) into v_today from sim.points_ledger l
    where l.member_id = p_member and l.action = p_action and l.reverses is null
      and l.created_at >= v_since
      -- A restoration corrects an earlier entry; it is not a new contribution (20261209000000).
      and l.source_key not like 'restored:%';
    if v_today >= v_rule.daily_cap then
      v_reason := 'daily_limit';
    end if;
  end if;
  if v_reason is null and v_conn.version is not null and v_rule.clique_points is not null and p_creator is not null then
    -- The Clique multiplier: the creator has been in the member's Clique, continuously, for at least clique_min_age.
    v_clique := exists (select 1 from social.clique_members m
                        where m.fan_id = p_member and m.creator_id = p_creator and m.removed_at is null
                          and m.added_at <= pg_catalog.now() - v_conn.clique_min_age);
  end if;
  v_points := case when v_clique then v_rule.clique_points else v_rule.points end;
  if v_reason is null and v_tracked then
    -- At most daily_issuance_cap CP a day for contributions, and creator_daily_cap from one creator's content.
    if (select coalesce(sum(l.points), 0) from sim.points_ledger l
        where l.member_id = p_member and l.reverses is null and l.points > 0 and l.created_at >= v_since
          and l.source_key not like 'restored:%'
          and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post'))
       + v_points > v_conn.daily_issuance_cap then
      v_reason := 'daily_issuance_limit';
    elsif p_creator is not null
          and (select coalesce(sum(l.points), 0) from sim.points_ledger l
               where l.member_id = p_member and l.creator_id = p_creator and l.reverses is null and l.points > 0
                 and l.created_at >= v_since and l.source_key not like 'restored:%'
                 and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share'))
              + v_points > v_conn.creator_daily_cap then
      v_reason := 'creator_daily_limit';
    end if;
  end if;
  if v_reason is not null then
    -- The action stands; it just isn't rewarded, now or later.
    if v_tracked then
      insert into sim.unrewarded (source_key, member_id, action, post_id, creator_id, reason, rule_version)
      values (p_key, p_member, p_action, p_post, p_creator, v_reason, v_set.rule_version)
      on conflict (source_key) do nothing;
    end if;
    return;
  end if;
  v_redeemable := case when not v_unified then v_rule.redeemable
                       when p_action = 'original_post' then v_set.original_posts_in_pool
                       else true end;
  if p_action = 'qualified_referral' then
    -- One referral award at a time across members, so the monthly budget can't be overshot (L4).
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:redeemable', 0));
    select coalesce(sum(l.points), 0) into v_month from sim.points_ledger l
    where l.redeemable and l.action = 'qualified_referral' and l.reverses is null and l.created_at > pg_catalog.date_trunc('month', pg_catalog.now());
    if v_month + v_points > v_set.monthly_redeemable_cap then
      return;
    end if;
  end if;
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id, clique, economy)
  values (p_member, p_action, v_points, v_redeemable,
          case when p_action = 'qualified_referral' then 'pending_review' else 'recognized' end,
          v_set.rule_version, p_key, p_creator, p_post, v_clique, v_unified)
  on conflict (source_key) do nothing;
end;
$$;
comment on function sim.award_core(uuid, text, text, uuid, uuid) is 'The award rules of 20261230000000, unchanged. Called only through sim.award (20261231300000), which first checks the member accepted every required document version.';
revoke all on function sim.award_core(uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- ops.set_economy_setting exactly as 20261230000000 wrote it.
create or replace function ops.set_economy_setting(p_actor text, p_setting text, p_value boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if p_actor is null or p_actor !~ '^[a-z][a-z0-9._-]{1,39}$' then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Name who is making the change (a short label, not an email).';
  end if;
  if char_length(v_reason) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_setting is null or p_setting not in ('unified_economy', 'original_posts_in_pool') or p_value is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_setting = 'unified_economy' then
    update sim.reward_settings set unified_economy = p_value, updated_at = pg_catalog.now(), updated_by = 'owner:' || p_actor where id;
  else
    update sim.reward_settings set original_posts_in_pool = p_value, updated_at = pg_catalog.now(), updated_by = 'owner:' || p_actor where id;
  end if;
  insert into sim.economy_events (setting, value, actor, reason) values (p_setting, p_value, p_actor, pg_catalog.left(v_reason, 300));
end;
$$;
revoke all on function ops.set_economy_setting(text, text, boolean, text) from public, anon, authenticated;
comment on function ops.set_economy_setting(text, text, boolean, text) is 'Owner only (SQL Editor): turns the unified economy, or original posts in the fan pool, on or off, with an actor and a reason, recorded in sim.economy_events.';

-- app_connection_progress exactly as 20261230000000 wrote it.
create or replace function public.app_connection_progress()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_conn sim.connection_rules := sim.connection_settings();
  v_score bigint := sim.connection_score(v_uid);
  v_level jsonb := sim.connection_level(v_score);
  v_acc jsonb := sim.member_accounting(v_uid);
  v_qual jsonb := sim.connection_qualification(v_uid);
  v_earn jsonb := sim.earnings_summary(v_uid);
begin
  return pg_catalog.jsonb_build_object(
    'score', v_score,
    -- CP awarded today (America/Toronto), against the daily issuance limit.
    'today', coalesce((select sum(l.points) from sim.points_ledger l
                       where l.member_id = v_uid and (not l.redeemable or l.economy) and l.reverses is null and l.points > 0
                         and l.source_key not like 'restored:%' and l.created_at >= sim.day_start(v_conn.time_zone)), 0),
    'daily_limit', v_conn.daily_issuance_cap,
    -- CP awarded this calendar month (Toronto): a monthly statistic; the lifetime score never resets.
    'this_month', coalesce((select sum(l.points) from sim.points_ledger l
                       where l.member_id = v_uid and (not l.redeemable or l.economy) and l.reverses is null and l.points > 0
                         and l.source_key not like 'restored:%'
                         and l.created_at >= pg_catalog.date_trunc('month', pg_catalog.now() at time zone v_conn.time_zone) at time zone v_conn.time_zone), 0),
    'level', v_level -> 'level',
    'level_name', v_level -> 'level_name',
    'next_level', v_level -> 'next_level',
    'next_name', v_level -> 'next_name',
    'next_threshold', v_level -> 'next_threshold',
    'remaining', v_level -> 'remaining',
    'progress_pct', v_level -> 'progress_pct',
    -- Display only: reaching it unlocks nothing (no qualification, eligibility or financial state).
    'qualification_target', v_conn.qualification_target,
    -- The lifetime score less points on integrity hold: what counts toward qualification.
    'qualifying_score', sim.qualifying_score(v_uid),
    'meets_qualification_target', sim.qualifying_score(v_uid) >= v_conn.qualification_target and sim.in_good_standing(v_uid),
    'clique_multiplier', v_conn.clique_multiplier,
    'unified_economy', (select s.unified_economy from sim.reward_settings s where s.id),
    'unsettled', v_acc -> 'unsettled',
    'settled', v_acc -> 'settled',
    'on_hold', v_acc -> 'on_hold',
    -- Qualification (unified economy) and the member's settled allocations, SIMULATED cents.
    'qualified', v_qual -> 'qualified',
    'qualification_state', v_qual -> 'state',
    'eligibility_paused', v_qual -> 'eligibility_paused',
    'settled_locked_cents', (v_earn #>> '{consumer,locked_cents}')::bigint,
    'settled_unlocked_cents', (v_earn #>> '{consumer,eligible_cents}')::bigint + (v_earn #>> '{consumer,settled_cents}')::bigint,
    'on_hold_cents', (v_earn #>> '{consumer,paused_cents}')::bigint,
    'levels', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', l.level, 'name', l.name, 'threshold', l.threshold) order by l.level)
               from sim.connection_levels l where l.version = v_conn.version));
end;
$$;
comment on function public.app_connection_progress() is 'The member''s own Connection Score (lifetime legitimate CP, each contribution once; settlement never reduces it), today''s CP against the daily limit, level and progress, and (unified economy) their unsettled, settled and held CP. The qualification target is display only.';

-- app_points_schedule exactly as 20261230000000 wrote it.
create or replace function public.app_points_schedule()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version text := (select s.rule_version from sim.reward_settings s where s.id);
begin
  perform v_uid;
  return coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'action', case r.action when 'qualified_referral_recognition' then 'qualified_referral' else r.action end,
             'label', r.label,
             'general', r.points,
             'clique', r.clique_points,
             'daily_limit', r.daily_cap)
           order by r.display_order, r.action)
         from sim.point_rules r where r.version = v_version and r.label is not null and r.points > 0), '[]'::jsonb);
end;
$$;
comment on function public.app_points_schedule() is 'The CP schedule in force: general and Clique points and how many of each action are rewarded a day.';

-- app_boost_overview exactly as 20261231500000 wrote it.
create or replace function public.app_boost_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_version text := (select s.rule_version from sim.reward_settings s where s.id);
  v_conn sim.connection_rules := sim.connection_settings();
  v_since timestamptz;
  v_score bigint := sim.connection_score(v_uid);
  v_level jsonb := sim.connection_level(v_score);
  v_issued integer;
  v_comment_min integer;
begin
  v_since := sim.day_start(v_conn.time_zone);
  -- The meaningful-comment length, measured from the rule itself (social.meaningful_comment), never restated here.
  select min(n) into v_comment_min from pg_catalog.generate_series(1, 1000) n where social.meaningful_comment(pg_catalog.repeat('a', n));
  -- CP from contributions today, counted as sim.award counts it against the daily issuance limit.
  select coalesce(sum(l.points), 0)::integer into v_issued from sim.points_ledger l
  where l.member_id = v_uid and l.reverses is null and l.points > 0 and l.created_at >= v_since
    and l.source_key not like 'restored:%'
    and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post');
  return pg_catalog.jsonb_build_object(
    'rule_version', v_version,
    'rewards_paused', coalesce((select s.paused from sim.reward_settings s where s.id), false),
    'time_zone', v_conn.time_zone,
    -- Every listed action of the version in force, earning or not (a like and an original post earn 0).
    'actions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'action', case r.action when 'qualified_referral_recognition' then 'qualified_referral' else r.action end,
                 'label', r.label,
                 'earns', r.points > 0,
                 'general', r.points,
                 'clique', case when r.points > 0 then r.clique_points end,
                 'daily_limit', case when r.points > 0 then r.daily_cap end,
                 'used_today', case when r.points > 0 and r.daily_cap is not null then u.used end,
                 'left_today', case when r.points > 0 and r.daily_cap is not null then greatest(r.daily_cap - u.used, 0) end)
               order by r.display_order, r.action)
               from sim.point_rules r
               cross join lateral (
                 select count(*)::integer as used from sim.points_ledger l
                 where l.member_id = v_uid and l.reverses is null and l.created_at >= v_since and l.source_key not like 'restored:%'
                   -- The referral is written under either name (recognition, or the one award of the unified economy).
                   and l.action in (r.action, case r.action when 'qualified_referral_recognition' then 'qualified_referral' else r.action end)) u
               where r.version = v_version and r.label is not null), '[]'::jsonb),
    'daily_issuance', pg_catalog.jsonb_build_object('limit', v_conn.daily_issuance_cap, 'used_today', v_issued,
                                                    'left_today', greatest(v_conn.daily_issuance_cap - v_issued, 0)),
    'creator_daily_limit', v_conn.creator_daily_cap,
    'clique', pg_catalog.jsonb_build_object(
      'multiplier', v_conn.clique_multiplier,
      'min_age_hours', (extract(epoch from v_conn.clique_min_age) / 3600)::numeric,
      -- Counts only: Clique memberships whose creator the multiplier applies to now, and those still waiting.
      'ready', (select count(*) from social.clique_members m
                where m.fan_id = v_uid and m.removed_at is null and m.added_at <= pg_catalog.now() - v_conn.clique_min_age),
      'waiting', (select count(*) from social.clique_members m
                  where m.fan_id = v_uid and m.removed_at is null and m.added_at > pg_catalog.now() - v_conn.clique_min_age)),
    'video', pg_catalog.jsonb_build_object('min_seconds', v_conn.video_min_seconds, 'required_share', v_conn.video_required_share),
    'share_requires_verification', v_conn.share_requires_verification,
    'duplicate_window_days', (extract(epoch from v_conn.duplicate_window) / 86400)::numeric,
    'comment_min_chars', v_comment_min,
    'progress', pg_catalog.jsonb_build_object(
      'score', v_score,
      'qualifying_score', sim.qualifying_score(v_uid),
      'qualification_target', v_conn.qualification_target,
      'meets_qualification_target', sim.qualifying_score(v_uid) >= v_conn.qualification_target and sim.in_good_standing(v_uid),
      'level', v_level -> 'level',
      'level_name', v_level -> 'level_name',
      'next_level', v_level -> 'next_level',
      'next_name', v_level -> 'next_name',
      'next_threshold', v_level -> 'next_threshold',
      'remaining', v_level -> 'remaining',
      'progress_pct', v_level -> 'progress_pct',
      -- As app_connection_progress: today and this calendar month (the score never resets).
      'today', coalesce((select sum(l.points) from sim.points_ledger l
                         where l.member_id = v_uid and (not l.redeemable or l.economy) and l.reverses is null and l.points > 0
                           and l.source_key not like 'restored:%' and l.created_at >= v_since), 0),
      'this_month', coalesce((select sum(l.points) from sim.points_ledger l
                         where l.member_id = v_uid and (not l.redeemable or l.economy) and l.reverses is null and l.points > 0
                           and l.source_key not like 'restored:%'
                           and l.created_at >= pg_catalog.date_trunc('month', pg_catalog.now() at time zone v_conn.time_zone) at time zone v_conn.time_zone), 0)),
    'levels', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('level', l.level, 'name', l.name, 'threshold', l.threshold) order by l.level)
                        from sim.connection_levels l where l.version = v_conn.version), '[]'::jsonb),
    -- The last 5 contributions that earned (as the server recorded them; never another member's id).
    'recent', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'action', x.action, 'points', x.points, 'clique', x.clique, 'status', x.state, 'created_at', x.created_at,
                 'creator_username', x.username, 'creator_display_name', x.display_name, 'post_id', x.post_id) order by x.id desc)
               from (select l.id, l.action, l.points, l.clique, sim.award_state(l.id) as state, l.created_at, p.username, p.display_name, l.post_id
                     from sim.points_ledger l
                     left join social.visible_members p on p.id = l.creator_id
                     where l.member_id = v_uid and l.reverses is null and l.points > 0 and l.source_key not like 'restored:%'
                     order by l.id desc limit 5) x), '[]'::jsonb));
end;
$$;
comment on function public.app_boost_overview() is 'Boost your score (UX-22, 20261231500000): the signed-in member''s score, level and progress, and every rule of the version in force (points with the Clique rate and wait, daily and per-creator limits with what is left today, video, share, duplicate and comment rules; zero-point actions with earns = false), and the last 5 contributions. Read only; changes nothing.';
revoke all on function public.app_boost_overview() from public, anon;
grant execute on function public.app_boost_overview() to authenticated;

-- app_unrepost exactly as 20261202000000 wrote it (no reward effect).
create or replace function public.app_unrepost(p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if not exists (select 1 from social.reposts r where r.reposter_id = v_uid and r.post_id = p_post) then
    return;
  end if;
  perform social.content_rate_check(v_uid, array['repost', 'unrepost'], 60);
  delete from social.reposts r where r.reposter_id = v_uid and r.post_id = p_post;
  insert into social.content_actions (member_id, action) values (v_uid, 'unrepost');
end;
$$;
comment on function public.app_unrepost(uuid) is 'Undoes the member''s repost. Does nothing if there was none.';
revoke all on function public.app_unrepost(uuid) from public, anon;
grant execute on function public.app_unrepost(uuid) to authenticated;

-- The repost reversal and the rule version setter (app_unrepost no longer calls the reversal).
drop function sim.reverse_repost(uuid, uuid);
alter table sim.connection_rules drop column repost_undo_reverses;
drop function ops.set_rule_version(text, text, text);
drop table sim.rule_version_events;

-- The cap settings, their guard and the would-be points.
drop trigger reward_settings_cap_mode_guard on sim.reward_settings;
drop function sim.reward_settings_cap_mode_guard();
alter table sim.reward_settings drop column aggregate_caps_enforced, drop column creator_cap_enforced;
alter table sim.unrewarded drop column points;
alter table sim.economy_events drop constraint economy_events_setting_check;
alter table sim.economy_events add constraint economy_events_setting_check
  check (setting in ('unified_economy', 'original_posts_in_pool'));

delete from supabase_migrations.schema_migrations where version = '20261231800000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: the pilot cap configuration is removed and the award functions, member reads, economy switch and repost undo are as before 20261231800000; every award, exclusion and setting change was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
