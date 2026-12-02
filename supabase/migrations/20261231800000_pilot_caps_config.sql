-- SP-UX-002 migration M5: pilot cap configuration (an economic configuration
-- change, reviewable on its own). Design: docs/sp-ux-002/pilot-caps-assessment.md,
-- section 9 (founder decisions of Dec 1, 2026: D10, D11, D13, D14, D15).
--
-- Independent of the migrations held from member Production
-- (supabase/members-held-migrations.txt) and of every other SP-UX-002
-- migration: it changes only objects defined in 20261205000000,
-- 20261230000000, 20261231300000 and 20261231500000, none of which a held
-- migration defines or replaces, and it does not replace app_founder_overview
-- or app_founder_program. Nothing is applied by this file to any setting: on
-- apply, both caps stay ENFORCED, exactly as before.
--
--   1. Two settings on sim.reward_settings, both default TRUE (enforce):
--      aggregate_caps_enforced (the 200 CP daily total and the per-action
--      daily counts for tracked post actions) and creator_cap_enforced (the
--      100 CP per creator per day). Each is changed only through
--      ops.set_economy_setting (owner/founder, SQL Editor, actor and reason),
--      which records every change in sim.economy_events; a guard trigger
--      refuses any other change of them. A change applies going forward only.
--   2. sim.award: the rewards pause is checked FIRST, before policy
--      acceptance, so nothing at all is written while paused (no
--      policies_not_accepted rows either).
--   3. sim.award_core: the body of 20261230000000 (renamed in
--      20261231300000) with three changes only: the per-action daily count
--      for tracked post actions and the 200 CP daily total are skipped while
--      aggregate_caps_enforced is false; the per-creator check is its own
--      check, governed by creator_cap_enforced (no longer an elsif of the
--      200); and an exclusion by the 200 or the per-creator limit records the
--      points the award would have been (Clique multiplier included) in the
--      new nullable sim.unrewarded.points. Eligibility, duplicates, own
--      content, share verification, Clique, referral counts and budget,
--      holds, integrity and rate limits are unchanged; no point value changes.
--   4. Member reads (app_connection_progress, app_points_schedule,
--      app_boost_overview): while aggregate caps are observed they return
--      null for the daily total and for the per-action daily limit and what
--      is left today of tracked post actions (referral rows keep their
--      counts); creator_daily_limit is null while the creator cap is observed.
--   5. Eight founder read functions (security definer, founder only,
--      testers and the founder excluded, aggregates; usernames only in review
--      lists), observation only: they never write or act. Shadow caps are
--      derived on read by replaying the ledger in the award function's order.
--   6. Scope addition (coordinator, Dec 2; docs/sp-ux-002/repost-reversal-economics.md):
--      ops.set_rule_version (owner only, actor and reason, recorded in the new
--      append-only sim.rule_version_events; refuses a version that does not
--      exist), and sim.connection_rules.repost_undo_reverses (default false,
--      so gam2-v1 and earlier stay false) with sim.reverse_repost, called by
--      app_unrepost: an undo reverses the repost award only if the award was
--      made under a version with the flag, before settlement, once. No gam2-v2
--      rows are created here and the active version is not changed, so with
--      gam2-v1 active an undo behaves exactly as before.

-- ---------------------------------------------------------------------------
-- 1. The settings and how they change

alter table sim.reward_settings
  add column aggregate_caps_enforced boolean not null default true,
  add column creator_cap_enforced boolean not null default true;
comment on column sim.reward_settings.aggregate_caps_enforced is 'SP-UX-002 M5 (decision D10): true (default) enforces the daily issuance limit (200 CP) and the per-action daily counts of tracked post actions; false observes them (awards go through, the founder sees the shadow). Changed only by ops.set_economy_setting, recorded in sim.economy_events.';
comment on column sim.reward_settings.creator_cap_enforced is 'SP-UX-002 M5 (decision D11): true (default) enforces the per-creator daily limit (100 CP from one creator); false observes it. Changed only by ops.set_economy_setting, recorded in sim.economy_events.';

alter table sim.economy_events drop constraint economy_events_setting_check;
alter table sim.economy_events add constraint economy_events_setting_check
  check (setting in ('unified_economy', 'original_posts_in_pool', 'aggregate_caps_enforced', 'creator_cap_enforced'));

-- Only ops.set_economy_setting changes the two cap modes (it names the setting it changes for this transaction).
create function sim.reward_settings_cap_mode_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.aggregate_caps_enforced is distinct from old.aggregate_caps_enforced
      and coalesce(pg_catalog.current_setting('sim.economy_setting', true), '') <> 'aggregate_caps_enforced')
     or (new.creator_cap_enforced is distinct from old.creator_cap_enforced
      and coalesce(pg_catalog.current_setting('sim.economy_setting', true), '') <> 'creator_cap_enforced') then
    raise exception 'cap_mode_changed_outside_set_economy_setting' using errcode = 'P0001',
      detail = 'Change aggregate_caps_enforced or creator_cap_enforced only with ops.set_economy_setting (actor and reason, recorded).';
  end if;
  return new;
end;
$$;
revoke all on function sim.reward_settings_cap_mode_guard() from public, anon, authenticated;
create trigger reward_settings_cap_mode_guard before update on sim.reward_settings
for each row execute function sim.reward_settings_cap_mode_guard();

-- The owner's switch for the economy settings: as 20261230000000, with the two cap modes added.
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
  if p_setting is null or p_setting not in ('unified_economy', 'original_posts_in_pool', 'aggregate_caps_enforced', 'creator_cap_enforced')
     or p_value is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_setting = 'unified_economy' then
    update sim.reward_settings set unified_economy = p_value, updated_at = pg_catalog.now(), updated_by = 'owner:' || p_actor where id;
  elsif p_setting = 'original_posts_in_pool' then
    update sim.reward_settings set original_posts_in_pool = p_value, updated_at = pg_catalog.now(), updated_by = 'owner:' || p_actor where id;
  elsif p_setting = 'aggregate_caps_enforced' then
    perform pg_catalog.set_config('sim.economy_setting', p_setting, true);
    update sim.reward_settings set aggregate_caps_enforced = p_value, updated_at = pg_catalog.now(), updated_by = 'owner:' || p_actor where id;
    perform pg_catalog.set_config('sim.economy_setting', '', true);
  else
    perform pg_catalog.set_config('sim.economy_setting', p_setting, true);
    update sim.reward_settings set creator_cap_enforced = p_value, updated_at = pg_catalog.now(), updated_by = 'owner:' || p_actor where id;
    perform pg_catalog.set_config('sim.economy_setting', '', true);
  end if;
  insert into sim.economy_events (setting, value, actor, reason) values (p_setting, p_value, p_actor, pg_catalog.left(v_reason, 300));
end;
$$;
revoke all on function ops.set_economy_setting(text, text, boolean, text) from public, anon, authenticated;
comment on function ops.set_economy_setting(text, text, boolean, text) is 'Owner only (SQL Editor): turns the unified economy, original posts in the fan pool, the aggregate caps (aggregate_caps_enforced: the 200 CP daily total and per-action daily counts) or the per-creator cap (creator_cap_enforced) on or off, with an actor and a reason, recorded in sim.economy_events. A change applies going forward only (20261231800000).';

-- The mode of a cap setting at a time: the latest recorded change at or before it, else the default (enforce).
create function sim.cap_enforced_at(p_setting text, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select e.value from sim.economy_events e
                   where e.setting = p_setting and e.changed_at <= p_at
                   order by e.changed_at desc, e.id desc limit 1), true);
$$;
revoke all on function sim.cap_enforced_at(text, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. What an excluded contribution would have earned

alter table sim.unrewarded add column points integer check (points is null or points > 0);
comment on column sim.unrewarded.points is 'SP-UX-002 M5: the points the award would have been (Clique multiplier included), recorded for daily_issuance_limit and creator_daily_limit exclusions from 20261231800000 on. Null for every earlier row and for other reasons; founder reads derive older values from the point rules and Clique history and label them derived.';

-- The points an award would have been, derived from the rules and the Clique history (for rows without a recorded value).
create function sim.derived_award_points(p_member uuid, p_creator uuid, p_action text, p_version text, p_at timestamptz)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when c.version is not null and r.clique_points is not null and p_creator is not null
                   and exists (select 1 from social.clique_members m
                               where m.fan_id = p_member and m.creator_id = p_creator
                                 and m.added_at <= p_at - c.clique_min_age and (m.removed_at is null or m.removed_at > p_at))
              then r.clique_points else r.points end
  from sim.point_rules r
  left join sim.connection_rules c on c.version = r.version
  where r.version = p_version and r.action = p_action;
$$;
revoke all on function sim.derived_award_points(uuid, uuid, text, text, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Awarding

-- Every Connection Point passes here: the pause first (nothing is written while
-- paused), then policy acceptance (20261231300000), then the award rules.
create or replace function sim.award(p_member uuid, p_action text, p_key text, p_creator uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select s.paused from sim.reward_settings s where s.id), false) then
    return;
  end if;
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
comment on function sim.award(uuid, text, text, uuid, uuid) is 'Every Connection Point passes here. While rewards are paused nothing is written (20261231800000); a member with a required document version not yet accepted earns nothing (recorded as policies_not_accepted, 20261231300000); otherwise sim.award_core applies the award rules.';
revoke all on function sim.award(uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- The award rules of 20261230000000 with the cap modes (20261231800000).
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
  -- The recognition follows a reviewed referral, which had its own limit. The per-action count of a tracked
  -- post action is an aggregate cap: skipped while aggregate_caps_enforced is false (referral counts always apply).
  if v_rule.daily_cap is not null and p_action <> 'qualified_referral_recognition'
     and (v_set.aggregate_caps_enforced or not v_tracked) then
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
  -- At most daily_issuance_cap CP a day for contributions (only while aggregate caps are enforced).
  if v_reason is null and v_tracked and v_set.aggregate_caps_enforced
     and (select coalesce(sum(l.points), 0) from sim.points_ledger l
          where l.member_id = p_member and l.reverses is null and l.points > 0 and l.created_at >= v_since
            and l.source_key not like 'restored:%'
            and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post'))
         + v_points > v_conn.daily_issuance_cap then
    v_reason := 'daily_issuance_limit';
  end if;
  -- At most creator_daily_cap CP a day from one creator's content: its own check and its own setting.
  if v_reason is null and v_tracked and v_set.creator_cap_enforced and p_creator is not null
     and (select coalesce(sum(l.points), 0) from sim.points_ledger l
          where l.member_id = p_member and l.creator_id = p_creator and l.reverses is null and l.points > 0
            and l.created_at >= v_since and l.source_key not like 'restored:%'
            and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share'))
         + v_points > v_conn.creator_daily_cap then
    v_reason := 'creator_daily_limit';
  end if;
  if v_reason is not null then
    -- The action stands; it just isn't rewarded, now or later. The 200 and per-creator exclusions record the
    -- points the award would have been (decided after the Clique test); the per-action count is decided before it.
    if v_tracked then
      insert into sim.unrewarded (source_key, member_id, action, post_id, creator_id, reason, rule_version, points)
      values (p_key, p_member, p_action, p_post, p_creator, v_reason, v_set.rule_version,
              case when v_reason in ('daily_issuance_limit', 'creator_daily_limit') then v_points end)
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
comment on function sim.award_core(uuid, text, text, uuid, uuid) is 'The award rules of 20261230000000 with the cap modes of 20261231800000: the per-action daily count of tracked post actions and the 200 CP daily total apply only while aggregate_caps_enforced; the per-creator limit is its own check under creator_cap_enforced; the 200 and per-creator exclusions record the would-be points. Called only through sim.award.';
revoke all on function sim.award_core(uuid, text, text, uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Member reads: no daily total or per-action remaining while observed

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
  v_aggregate boolean := coalesce((select s.aggregate_caps_enforced from sim.reward_settings s where s.id), true);
begin
  return pg_catalog.jsonb_build_object(
    'score', v_score,
    -- CP awarded today (America/Toronto), against the daily issuance limit.
    'today', coalesce((select sum(l.points) from sim.points_ledger l
                       where l.member_id = v_uid and (not l.redeemable or l.economy) and l.reverses is null and l.points > 0
                         and l.source_key not like 'restored:%' and l.created_at >= sim.day_start(v_conn.time_zone)), 0),
    -- Null while the aggregate caps are observed (20261231800000): there is no daily total then.
    'daily_limit', case when v_aggregate then v_conn.daily_issuance_cap end,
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
comment on function public.app_connection_progress() is 'The member''s own Connection Score (lifetime legitimate CP, each contribution once; settlement never reduces it), today''s CP against the daily limit (null while the aggregate caps are observed, 20261231800000), level and progress, and (unified economy) their unsettled, settled and held CP. The qualification target is display only.';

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
  v_aggregate boolean := coalesce((select s.aggregate_caps_enforced from sim.reward_settings s where s.id), true);
begin
  perform v_uid;
  return coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'action', case r.action when 'qualified_referral_recognition' then 'qualified_referral' else r.action end,
             'label', r.label,
             'general', r.points,
             'clique', r.clique_points,
             -- Tracked post actions have no daily count while the aggregate caps are observed; referrals keep theirs.
             'daily_limit', case when v_aggregate
                                   or r.action not in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post')
                                 then r.daily_cap end)
           order by r.display_order, r.action)
         from sim.point_rules r where r.version = v_version and r.label is not null and r.points > 0), '[]'::jsonb);
end;
$$;
comment on function public.app_points_schedule() is 'The CP schedule in force: general and Clique points and how many of each action are rewarded a day (null for tracked post actions while the aggregate caps are observed, 20261231800000).';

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
  v_aggregate boolean := coalesce((select s.aggregate_caps_enforced from sim.reward_settings s where s.id), true);
  v_creator boolean := coalesce((select s.creator_cap_enforced from sim.reward_settings s where s.id), true);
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
    -- While the aggregate caps are observed (20261231800000), tracked post actions have no daily count.
    'actions', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'action', case r.action when 'qualified_referral_recognition' then 'qualified_referral' else r.action end,
                 'label', r.label,
                 'earns', r.points > 0,
                 'general', r.points,
                 'clique', case when r.points > 0 then r.clique_points end,
                 'daily_limit', case when r.points > 0 and k.counted then r.daily_cap end,
                 'used_today', case when r.points > 0 and r.daily_cap is not null and k.counted then u.used end,
                 'left_today', case when r.points > 0 and r.daily_cap is not null and k.counted then greatest(r.daily_cap - u.used, 0) end)
               order by r.display_order, r.action)
               from sim.point_rules r
               cross join lateral (
                 select v_aggregate or r.action not in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post') as counted) k
               cross join lateral (
                 select count(*)::integer as used from sim.points_ledger l
                 where l.member_id = v_uid and l.reverses is null and l.created_at >= v_since and l.source_key not like 'restored:%'
                   -- The referral is written under either name (recognition, or the one award of the unified economy).
                   and l.action in (r.action, case r.action when 'qualified_referral_recognition' then 'qualified_referral' else r.action end)) u
               where r.version = v_version and r.label is not null), '[]'::jsonb),
    -- Null while the aggregate caps are observed: there is no daily total then.
    'daily_issuance', case when v_aggregate then
                        pg_catalog.jsonb_build_object('limit', v_conn.daily_issuance_cap, 'used_today', v_issued,
                                                      'left_today', greatest(v_conn.daily_issuance_cap - v_issued, 0)) end,
    -- Null while the per-creator limit is observed.
    'creator_daily_limit', case when v_creator then v_conn.creator_daily_cap end,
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
comment on function public.app_boost_overview() is 'Boost your score (UX-22, 20261231500000): the signed-in member''s score, level and progress, and every rule of the version in force (points with the Clique rate and wait, daily and per-creator limits with what is left today, video, share, duplicate and comment rules; zero-point actions with earns = false), and the last 5 contributions. While the aggregate caps are observed, the daily total and the per-action counts of tracked post actions are null; while the per-creator limit is observed, creator_daily_limit is null (20261231800000). Read only; changes nothing.';

-- ---------------------------------------------------------------------------
-- 4b. The active rule version: an audited setter, so a later version never needs a migration

create table sim.rule_version_events (
  id          bigint generated always as identity primary key,
  before_version text not null,
  after_version  text not null,
  actor       text not null check (actor ~ '^[a-z][a-z0-9._-]{1,39}$'),
  reason      text not null check (char_length(reason) between 3 and 300),
  changed_at  timestamptz not null default pg_catalog.now()
);
comment on table sim.rule_version_events is 'SP-UX-002 M5: every change of the active point rule version (sim.reward_settings.rule_version): from, to, who, why, when. Append-only.';
create trigger rule_version_events_append_only before update or delete on sim.rule_version_events
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();
alter table sim.rule_version_events enable row level security;
revoke all on table sim.rule_version_events from public, anon, authenticated;

-- Owner only (SQL Editor). Refuses a version without its point rules, connection rules and first level.
create function ops.set_rule_version(p_actor text, p_version text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_before text;
begin
  if p_actor is null or p_actor !~ '^[a-z][a-z0-9._-]{1,39}$' then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Name who is making the change (a short label, not an email).';
  end if;
  if char_length(v_reason) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if p_version is null
     or not exists (select 1 from sim.point_rules r where r.version = p_version)
     or not exists (select 1 from sim.connection_rules c where c.version = p_version)
     or not exists (select 1 from sim.connection_levels l where l.version = p_version and l.level = 1 and l.threshold = 0) then
    raise exception 'unknown_rule_version' using errcode = 'P0001',
      detail = 'The version needs its point rules, connection rules and levels before it can be made active.';
  end if;
  select s.rule_version into v_before from sim.reward_settings s where s.id for update;
  if v_before = p_version then
    raise exception 'already_active' using errcode = 'P0001';
  end if;
  update sim.reward_settings set rule_version = p_version, updated_at = pg_catalog.now(), updated_by = 'owner:' || p_actor where id;
  insert into sim.rule_version_events (before_version, after_version, actor, reason)
  values (v_before, p_version, p_actor, pg_catalog.left(v_reason, 300));
end;
$$;
revoke all on function ops.set_rule_version(text, text, text) from public, anon, authenticated;
comment on function ops.set_rule_version(text, text, text) is 'Owner only (SQL Editor, 20261231800000): makes an existing point rule version active (it must have point rules, connection rules and a first level), with an actor and a reason, recorded in sim.rule_version_events. Applies going forward only: every award keeps the version it was made under.';

-- ---------------------------------------------------------------------------
-- 4c. Repost reversal on undo (SP-UX-001 D11; docs/sp-ux-002/repost-reversal-economics.md, section 8)

alter table sim.connection_rules add column repost_undo_reverses boolean not null default false;
comment on column sim.connection_rules.repost_undo_reverses is 'SP-UX-002 M5: whether undoing a repost before its award is settled reverses that award, for awards made under this version only (never retroactive). False for gam2-v1 and every earlier version; meant to be true only for gam2-v2 (Rules 1.2).';

-- Undoing a repost: reverse its award once, before settlement, only if the award's own version says so.
-- Settled awards are never clawed back; an open hold on the reversed award is closed as resolved. The
-- reversed award row stays, so it keeps counting toward that day's limits and a repost again never earns.
-- Runs while rewards are paused too (a pause stops issuance, not corrections; to be confirmed by the founder).
create function sim.reverse_repost(p_member uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_award sim.points_ledger%rowtype;
begin
  if p_member is null or p_post is null then
    return;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sim.award:' || p_member::text, 0));
  -- A month close holds this lock exclusively: an undo during a close waits, then finds the award settled.
  perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('splitpost:sim_close', 0));
  select * into v_award from sim.points_ledger l
  where l.source_key = 'repost:' || p_member::text || ':' || p_post::text and l.reverses is null;
  if not found
     or not coalesce((select c.repost_undo_reverses from sim.connection_rules c where c.version = v_award.rule_version), false)
     or sim.award_state(v_award.id) in ('reversal', 'rejected', 'settled') then
    return;
  end if;
  perform sim.reverse(v_award.source_key, 'repost-undone:' || v_award.id::text);
  if sim.award_held(v_award.id) then
    insert into sim.award_hold_releases (award_id, reason, released_by)
    values (v_award.id, 'Resolved: repost undone and reversed', 'system:repost-undo')
    on conflict (award_id) do nothing;
  end if;
end;
$$;
revoke all on function sim.reverse_repost(uuid, uuid) from public, anon, authenticated;
comment on function sim.reverse_repost(uuid, uuid) is 'Server only (20261231800000): when a repost is undone, reverses its award once through sim.reverse (reason key repost-undone:<award id>) if the award''s rule version has repost_undo_reverses and it is not settled, rejected or already reversed; closes an open hold on it as resolved. Never retroactive; settled points are never clawed back.';

-- As 20261202000000, then the reversal (inert unless the award's version has the flag).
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
  perform sim.reverse_repost(v_uid, p_post);
end;
$$;
comment on function public.app_unrepost(uuid) is 'Undoes the member''s repost. Does nothing if there was none. Under a rule version with repost_undo_reverses, an award not yet settled is reversed once (20261231800000).';
revoke all on function public.app_unrepost(uuid) from public, anon;
grant execute on function public.app_unrepost(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Founder observation (read only; never writes or acts)

-- Whether a member's activity counts in pilot figures: testers and the founder are reported apart.
create function sim.pilot_counted(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_member is not null and analytics.class_for(p_member) = 'actual';
$$;
revoke all on function sim.pilot_counted(uuid) from public, anon, authenticated;

-- The event stream (written by triggers on the authoritative tables, whether or not an award follows), for the
-- founder's pilot reads only: actual activity unless p_actual_only is false (operations counts every row).
create function sim.pilot_events(p_from timestamptz, p_to timestamptz, p_actual_only boolean default true)
returns table (name text, actor_id uuid, creator_id uuid, post_id uuid, occurred_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.name, e.actor_id, e.creator_id, e.post_id, e.occurred_at from analytics.events e
  where (p_from is null or e.occurred_at >= p_from) and e.occurred_at < p_to and (not p_actual_only or e.data_class = 'actual');
$$;
revoke all on function sim.pilot_events(timestamptz, timestamptz, boolean) from public, anon, authenticated;

-- The reporting window: p_from defaults to the pilot start once reached, else the last 28 days; at most 400 days.
create function sim.pilot_window(p_from timestamptz, p_to timestamptz)
returns table (from_at timestamptz, to_at timestamptz, window_default text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := pg_catalog.now();
  v_start timestamptz := ops.pilot_starts_at();
begin
  to_at := coalesce(p_to, v_now);
  if p_from is not null then
    from_at := p_from;
    window_default := 'given';
  elsif v_start is not null and v_start <= v_now then
    from_at := v_start;
    window_default := 'pilot_start';
  else
    from_at := least(to_at, v_now) - interval '28 days';
    window_default := 'last_28_days (no pilot start reached)';
  end if;
  if from_at >= to_at or to_at - from_at > interval '400 days' then
    raise exception 'invalid_request' using errcode = 'P0001', detail = 'The window must start before it ends and span at most 400 days.';
  end if;
  return next;
end;
$$;
revoke all on function sim.pilot_window(timestamptz, timestamptz) from public, anon, authenticated;

-- What every founder pilot output carries: when, the window, the modes now and the mode periods in the window.
create function sim.pilot_meta(p_from timestamptz, p_to timestamptz, p_window_default text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'generated_at', pg_catalog.now(),
    'from', p_from,
    'to', p_to,
    'window', p_window_default,
    'rule_version', s.rule_version,
    'rewards_paused', s.paused,
    'unified_economy', s.unified_economy,
    'modes', pg_catalog.jsonb_build_object(
      'aggregate_caps', case when s.aggregate_caps_enforced then 'enforce' else 'observe' end,
      'creator_cap', case when s.creator_cap_enforced then 'enforce' else 'observe' end),
    'mode_periods', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'setting', x.setting, 'mode', case when x.value then 'enforce' else 'observe' end,
               'from', x.f, 'to', x.t, 'changed_by', x.actor, 'reason', x.reason) order by x.setting, x.f nulls first)
      from (select e.setting, e.value, e.changed_at as f,
                   pg_catalog.lead(e.changed_at) over (partition by e.setting order by e.changed_at, e.id) as t, e.actor, e.reason
            from sim.economy_events e where e.setting in ('aggregate_caps_enforced', 'creator_cap_enforced')
            union all
            select k.setting, true, null::timestamptz,
                   (select min(e.changed_at) from sim.economy_events e where e.setting = k.setting), null::text, 'default (20261231800000)'
            from (values ('aggregate_caps_enforced'), ('creator_cap_enforced')) k (setting)) x
      where (x.t is null or x.t > p_from) and (x.f is null or x.f < p_to)), '[]'::jsonb),
    'testers', 'excluded (testers and the founder are reported apart)',
    'baseline', 'pilot week 1 (early access is indicative, small n)')
  from sim.reward_settings s where s.id;
$$;
revoke all on function sim.pilot_meta(timestamptz, timestamptz, text) from public, anon, authenticated;

-- The shadow caps, derived on read (no table): every tracked contribution award of
-- the Toronto days touching [p_from, p_to), replayed per member and day in ledger
-- id order exactly as sim.award_core decides: the per-action count, then the 200,
-- then the per-creator limit; a row the replay excludes adds nothing to the
-- running totals. Restorations are never contributions. would_exclude names the
-- cap that would have excluded the award had every cap been enforced;
-- aggregate_enforced and creator_enforced give the mode in force when it was
-- awarded. Testers and the founder are left out.
create function sim.pilot_shadow(p_from timestamptz, p_to timestamptz)
returns table (award_id bigint, member_id uuid, creator_id uuid, action text, points integer, clique boolean,
               created_at timestamptz, day date, would_exclude text, aggregate_enforced boolean, creator_enforced boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
  v_tz text := (sim.connection_settings()).time_zone;
  v_member uuid;
  v_day date;
  v_counts jsonb;
  v_total integer;
  v_creators jsonb;
begin
  for r in
    select l.id, l.member_id, l.creator_id, l.action, l.points, l.clique, l.created_at,
           (l.created_at at time zone c.time_zone)::date as d,
           pr.daily_cap, c.daily_issuance_cap, c.creator_daily_cap
    from sim.points_ledger l
    join sim.connection_rules c on c.version = l.rule_version
    left join sim.point_rules pr on pr.version = l.rule_version and pr.action = l.action
    where l.reverses is null and l.points > 0 and l.source_key not like 'restored:%'
      and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post')
      and l.created_at >= pg_catalog.date_trunc('day', p_from at time zone v_tz) at time zone v_tz
      and l.created_at < p_to
      and sim.pilot_counted(l.member_id)
    order by l.member_id, d, l.id
  loop
    if v_member is distinct from r.member_id or v_day is distinct from r.d then
      v_member := r.member_id;
      v_day := r.d;
      v_counts := '{}'::jsonb;
      v_total := 0;
      v_creators := '{}'::jsonb;
    end if;
    would_exclude := null;
    if r.daily_cap is not null and coalesce((v_counts ->> r.action)::integer, 0) >= r.daily_cap then
      would_exclude := 'daily_limit';
    elsif v_total + r.points > r.daily_issuance_cap then
      would_exclude := 'daily_issuance_limit';
    elsif r.creator_id is not null and r.action <> 'original_post'
          and coalesce((v_creators ->> r.creator_id::text)::integer, 0) + r.points > r.creator_daily_cap then
      would_exclude := 'creator_daily_limit';
    end if;
    if would_exclude is null then
      v_counts := v_counts || pg_catalog.jsonb_build_object(r.action, coalesce((v_counts ->> r.action)::integer, 0) + 1);
      v_total := v_total + r.points;
      if r.creator_id is not null and r.action <> 'original_post' then
        v_creators := v_creators || pg_catalog.jsonb_build_object(r.creator_id::text, coalesce((v_creators ->> r.creator_id::text)::integer, 0) + r.points);
      end if;
    end if;
    if r.created_at >= p_from then
      award_id := r.id;
      member_id := r.member_id;
      creator_id := r.creator_id;
      action := r.action;
      points := r.points;
      clique := r.clique;
      created_at := r.created_at;
      day := r.d;
      aggregate_enforced := sim.cap_enforced_at('aggregate_caps_enforced', r.created_at);
      creator_enforced := sim.cap_enforced_at('creator_cap_enforced', r.created_at);
      return next;
    end if;
  end loop;
end;
$$;
revoke all on function sim.pilot_shadow(timestamptz, timestamptz) from public, anon, authenticated;

-- Concentration of a set of per-member values: members, total, the top 10% share and the Gini coefficient.
create function sim.concentration(p_values numeric[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with v as (select x, pg_catalog.row_number() over (order by x) as i, count(*) over () as n, sum(x) over () as t
             from pg_catalog.unnest(p_values) x where x > 0)
  select pg_catalog.jsonb_build_object(
    'members', coalesce(max(v.n), 0),
    'total', coalesce(max(v.t), 0),
    'top10_share_pct', case when max(v.t) > 0 then round(100 * (select sum(y.x) from (select v2.x from v v2 order by v2.x desc
                                                         limit greatest(ceil(max(v.n) * 0.1)::integer, 1)) y) / max(v.t), 1) end,
    'gini', case when max(v.t) > 0 then round((2 * sum(v.i * v.x)) / (max(v.n) * max(v.t)) - (max(v.n) + 1)::numeric / max(v.n), 3) end)
  from v;
$$;
revoke all on function sim.concentration(numeric[]) from public, anon, authenticated;

-- Whether an award counts in the Connection Score now (standing, not on hold).
create function sim.counts_toward_qualification(p_award bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from sim.points_ledger l
                 where l.id = p_award and l.reverses is null and l.points > 0 and (not l.redeemable or l.economy)
                   and sim.award_state(l.id) in ('recognized', 'approved', 'settled') and not sim.award_held(l.id));
$$;
revoke all on function sim.counts_toward_qualification(bigint) from public, anon, authenticated;

-- 5.1 Shadow caps per day and per member-day.
create function public.app_founder_pilot_caps(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  w record;
begin
  perform v_uid;
  select * into w from sim.pilot_window(p_from, p_to);
  return sim.pilot_meta(w.from_at, w.to_at, w.window_default) || (
    with s as (select * from sim.pilot_shadow(w.from_at, w.to_at)),
    -- Only exclusions of a cap that was observed when the award was made: an enforced cap excluded them for real (sim.unrewarded).
    x as (select s.*, (s.would_exclude in ('daily_limit', 'daily_issuance_limit') and not s.aggregate_enforced)
                       or (s.would_exclude = 'creator_daily_limit' and not s.creator_enforced) as shadow
          from s),
    u as (select (u.created_at at time zone (sim.connection_settings()).time_zone)::date as day, u.reason, count(*) as n
          from sim.unrewarded u
          where u.created_at >= w.from_at and u.created_at < w.to_at and sim.pilot_counted(u.member_id)
            and u.reason in ('daily_limit', 'daily_issuance_limit', 'creator_daily_limit')
          group by 1, 2)
    select pg_catalog.jsonb_build_object(
      'label', 'derived: the ledger replayed per member and Toronto day in the award function''s order (per-action count, then the 200, then per creator); exact',
      'days', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'day', d.day,
                 'issued_cp', d.issued_cp,
                 -- Gross (every award, as the caps count them) and net of later reversals (a repost undone, a removal).
                 'issued_cp_net_of_reversals', d.issued_net,
                 'awards', d.awards,
                 'members', d.members,
                 'would_be_excluded', pg_catalog.jsonb_build_object(
                    'daily_limit', pg_catalog.jsonb_build_object('count', d.n_action, 'cp', d.cp_action),
                    'daily_issuance_limit', pg_catalog.jsonb_build_object('count', d.n_total, 'cp', d.cp_total),
                    'creator_daily_limit', pg_catalog.jsonb_build_object('count', d.n_creator, 'cp', d.cp_creator)),
                 'members_over_a_cap', d.members_over,
                 'excluded_while_enforced', coalesce((select pg_catalog.jsonb_object_agg(u.reason, u.n) from u where u.day = d.day), '{}'::jsonb))
               order by d.day)
               from (select x.day, sum(x.points) as issued_cp, count(*) as awards,
                            coalesce(sum(x.points) filter (where sim.award_state(x.award_id) not in ('reversal', 'rejected')), 0) as issued_net, count(distinct x.member_id) as members,
                            count(*) filter (where x.shadow and x.would_exclude = 'daily_limit') as n_action,
                            coalesce(sum(x.points) filter (where x.shadow and x.would_exclude = 'daily_limit'), 0) as cp_action,
                            count(*) filter (where x.shadow and x.would_exclude = 'daily_issuance_limit') as n_total,
                            coalesce(sum(x.points) filter (where x.shadow and x.would_exclude = 'daily_issuance_limit'), 0) as cp_total,
                            count(*) filter (where x.shadow and x.would_exclude = 'creator_daily_limit') as n_creator,
                            coalesce(sum(x.points) filter (where x.shadow and x.would_exclude = 'creator_daily_limit'), 0) as cp_creator,
                            count(distinct x.member_id) filter (where x.shadow) as members_over
                     from x group by x.day) d), '[]'::jsonb),
      -- Review list: member-days with a would-be exclusion, the largest first (at most 200).
      'member_days', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'username', p.username, 'day', m.day, 'issued_cp', m.issued_cp, 'awards', m.awards,
                 'would_be_excluded_cp', m.excluded_cp, 'would_be_excluded', m.excluded_n, 'caps', m.caps, 'actions', m.actions)
               order by m.excluded_cp desc, m.day, p.username)
               from (select x.member_id, x.day, sum(x.points) as issued_cp, count(*) as awards,
                            coalesce(sum(x.points) filter (where x.shadow), 0) as excluded_cp, count(*) filter (where x.shadow) as excluded_n,
                            pg_catalog.to_jsonb(array(select distinct y.would_exclude from x y
                                                      where y.member_id = x.member_id and y.day = x.day and y.shadow order by 1)) as caps,
                            (select pg_catalog.jsonb_object_agg(z.action, z.n) from (select y.action, count(*) as n from x y
                                                      where y.member_id = x.member_id and y.day = x.day group by y.action) z) as actions
                     from x group by x.member_id, x.day
                     having count(*) filter (where x.shadow) > 0
                     order by 5 desc limit 200) m
               left join public.profiles p on p.id = m.member_id), '[]'::jsonb))
  );
end;
$$;
comment on function public.app_founder_pilot_caps(timestamptz, timestamptz) is 'Founder (SP-UX-002 M5): per Toronto day, CP issued and what each observed cap (per-action count, the 200, per creator) would have excluded, count and CP, and members over a cap; the review list of member-days. Derived on read by replaying the ledger in the award function''s order; observation only. Testers and the founder excluded.';

-- 5.2 The per-creator limit: restrictions while enforced, the replay while observed, each pair with context.
create function public.app_founder_creator_cap(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  w record;
begin
  perform v_uid;
  select * into w from sim.pilot_window(p_from, p_to);
  return sim.pilot_meta(w.from_at, w.to_at, w.window_default) || (
    with enforced as (
      select u.member_id, u.creator_id, u.created_at,
             coalesce(u.points, sim.derived_award_points(u.member_id, u.creator_id, u.action, u.rule_version, u.created_at)) as points,
             u.points is not null as recorded
      from sim.unrewarded u
      where u.reason = 'creator_daily_limit' and u.created_at >= w.from_at and u.created_at < w.to_at and sim.pilot_counted(u.member_id)),
    observed as (
      select s.member_id, s.creator_id, s.created_at, s.points
      from sim.pilot_shadow(w.from_at, w.to_at) s
      where s.would_exclude = 'creator_daily_limit' and not s.creator_enforced),
    pairs as (
      select a.member_id, a.creator_id, count(*) filter (where a.k = 'enforced') as restricted, coalesce(sum(a.points) filter (where a.k = 'enforced'), 0) as restricted_cp,
             count(*) filter (where a.k = 'observed') as would_be, coalesce(sum(a.points) filter (where a.k = 'observed'), 0) as would_be_cp
      from (select 'enforced' as k, e.member_id, e.creator_id, e.points from enforced e
            union all select 'observed', o.member_id, o.creator_id, o.points from observed o) a
      group by a.member_id, a.creator_id),
    acts as (
      select e.actor_id, e.creator_id, e.post_id, e.name from sim.pilot_events(w.from_at, w.to_at) e
      where e.name in ('post_saved', 'comment_added', 'post_reposted', 'post_liked', 'post_shared')
        and e.creator_id is not null and e.actor_id is distinct from e.creator_id),
    ctx as (
      select p.*,
             (select a.granted_at from ops.member_access a where a.user_id = p.member_id) as granted_at,
             exists (select 1 from social.follows f where f.follower_id = p.member_id and f.creator_id = p.creator_id) as follows,
             (select pg_catalog.now() - m.added_at from social.clique_members m
              where m.fan_id = p.member_id and m.creator_id = p.creator_id and m.removed_at is null) as clique_age,
             (select count(distinct a.creator_id) from acts a where a.actor_id = p.member_id) as creators_engaged,
             (select count(*) from acts a where a.actor_id = p.member_id) as actions_all,
             (select count(*) from acts a where a.actor_id = p.member_id and a.creator_id = p.creator_id) as actions_pair,
             (select count(*) from acts a where a.actor_id = p.creator_id and a.creator_id = p.member_id) as reciprocity_back,
             (select count(*) from social.comments c join social.posts s on s.id = c.post_id
              where c.author_id = p.member_id and s.author_id = p.creator_id and c.created_at >= w.from_at and c.created_at < w.to_at) as comments,
             (select count(distinct sim.normalized_text(c.body)) from social.comments c join social.posts s on s.id = c.post_id
              where c.author_id = p.member_id and s.author_id = p.creator_id and c.created_at >= w.from_at and c.created_at < w.to_at) as distinct_comments
      from pairs p)
    select pg_catalog.jsonb_build_object(
      'enforced', pg_catalog.jsonb_build_object(
        'restricted', (select count(*) from enforced),
        'restricted_cp', (select coalesce(sum(e.points), 0) from enforced e),
        'value_recorded', (select count(*) from enforced e where e.recorded),
        'value_derived', (select count(*) from enforced e where not e.recorded),
        'members', (select count(distinct e.member_id) from enforced e),
        'creators', (select count(distinct e.creator_id) from enforced e),
        'label', 'unrewarded.points where recorded (from 20261231800000); older rows derived from the point rules and Clique history'),
      'observed', pg_catalog.jsonb_build_object(
        'would_be_restricted', (select count(*) from observed),
        'would_be_restricted_cp', (select coalesce(sum(o.points), 0) from observed o),
        'members', (select count(distinct o.member_id) from observed o),
        'creators', (select count(distinct o.creator_id) from observed o),
        'label', 'derived: replay of the ledger while the per-creator limit was observed'),
      -- Likely legitimate (9.5): tenure over 14 days, at least 3 other creators engaged and no reciprocity ring.
      'likely_legitimate_pairs', (select count(*) from ctx c
                                  where c.granted_at < pg_catalog.now() - interval '14 days' and c.creators_engaged - 1 >= 3 and c.reciprocity_back < 5),
      -- Review list: the top pairs (at most 50), usernames only.
      'top_pairs', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                     'member', mp.username, 'creator', cp.username,
                     'restricted', c.restricted, 'restricted_cp', c.restricted_cp, 'would_be_restricted', c.would_be, 'would_be_restricted_cp', c.would_be_cp,
                     'context', pg_catalog.jsonb_build_object(
                       'tenure_days', floor(extract(epoch from pg_catalog.now() - c.granted_at) / 86400),
                       'follows_creator', c.follows,
                       'clique_age_hours', floor(extract(epoch from c.clique_age) / 3600),
                       'other_creators_engaged', greatest(c.creators_engaged - 1, 0),
                       'share_of_actions_on_creator_pct', case when c.actions_all > 0 then round(100.0 * c.actions_pair / c.actions_all, 1) end,
                       'reciprocity_back', c.reciprocity_back,
                       'comment_text_diversity', case when c.comments > 0 then round(c.distinct_comments::numeric / c.comments, 2) end,
                       'likely_legitimate', c.granted_at < pg_catalog.now() - interval '14 days' and c.creators_engaged - 1 >= 3 and c.reciprocity_back < 5))
                     order by c.restricted_cp + c.would_be_cp desc, mp.username, cp.username)
                   from (select * from ctx order by restricted_cp + would_be_cp desc limit 50) c
                   left join public.profiles mp on mp.id = c.member_id
                   left join public.profiles cp on cp.id = c.creator_id), '[]'::jsonb))
  );
end;
$$;
comment on function public.app_founder_creator_cap(timestamptz, timestamptz) is 'Founder (SP-UX-002 M5, decision D11): the per-creator limit. Enforced periods: count and value restricted (sim.unrewarded.points; older rows derived and labelled), distinct members and creators. Observed periods: the replayed equivalent. Top pairs with context (tenure, follow, Clique age, other creators engaged, share of actions, reciprocity, comment-text diversity). Observation only; testers and the founder excluded.';

-- 5.3 Concentration and pool dilution.
create function public.app_founder_pilot_concentration(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  w record;
  v_pool bigint := coalesce(sim.open_pool_cents(), 0);
  v_unified boolean := coalesce((select s.unified_economy from sim.reward_settings s where s.id), false);
begin
  perform v_uid;
  select * into w from sim.pilot_window(p_from, p_to);
  return sim.pilot_meta(w.from_at, w.to_at, w.window_default) || (
    with rows as (
      select l.id, l.member_id, l.points, l.created_at, l.redeemable and sim.in_pool(l.id) as in_pool
      from sim.points_ledger l
      where l.created_at >= w.from_at and l.created_at < w.to_at and sim.pilot_counted(l.member_id)
        and sim.counts_toward_qualification(l.id)),
    excluded as (
      select s.award_id from sim.pilot_shadow(w.from_at, w.to_at) s
      where (s.would_exclude in ('daily_limit', 'daily_issuance_limit') and not s.aggregate_enforced)
         or (s.would_exclude = 'creator_daily_limit' and not s.creator_enforced)),
    per_member as (
      select r.member_id, sum(r.points) as cp, coalesce(sum(r.points) filter (where r.in_pool), 0) as pool_cp,
             coalesce(sum(r.points) filter (where r.in_pool and r.id not in (select e.award_id from excluded e)), 0) as pool_cp_capped
      from rows r group by r.member_id),
    quartiles as (select m.*, pg_catalog.ntile(4) over (order by m.cp) as q from per_member m),
    weeks as (
      select ops.week_start(r.created_at) as ws, r.member_id, sum(r.points) filter (where r.in_pool) as pool_cp, sum(r.points) as cp
      from rows r group by 1, 2),
    pool_now as (select coalesce(sum(o.points), 0) as points from sim.outstanding() o),
    pool_excluded as (select coalesce(sum(l.points), 0) as points from sim.points_ledger l
                      where l.id in (select e.award_id from excluded e) and sim.in_pool(l.id))
    select pg_catalog.jsonb_build_object(
      'all_cp', sim.concentration(coalesce((select array_agg(m.cp::numeric) from per_member m), '{}')),
      'pool_eligible_cp', sim.concentration(coalesce((select array_agg(m.pool_cp::numeric) from per_member m), '{}')),
      -- Review threshold (9.5): the top 10% hold more than 60% of pool-eligible CP in a week.
      'weekly', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                  'week_start', k.ws,
                  'all_cp', sim.concentration(k.cps),
                  'pool_eligible_cp', sim.concentration(k.pools),
                  'review', coalesce((sim.concentration(k.pools) ->> 'top10_share_pct')::numeric > 60, false)) order by k.ws)
                from (select wk.ws, array_agg(wk.cp::numeric) as cps, array_agg(coalesce(wk.pool_cp, 0)::numeric) as pools
                      from weeks wk group by wk.ws) k), '[]'::jsonb),
      'review_threshold', 'top 10% > 60% of pool-eligible CP in a week',
      'dilution', pg_catalog.jsonb_build_object(
        'label', case when v_unified and v_pool > 0 then 'real (unified economy on, open pool)' else 'illustrative (economy off or no open pool: no simulated money moves)' end,
        'open_pool_cents', v_pool,
        'pool_points', (select p.points from pool_now p),
        'pool_points_without_would_be_excluded', (select p.points - e.points from pool_now p, pool_excluded e),
        'value_per_point_cents', case when (select p.points from pool_now p) > 0 then round(v_pool::numeric / (select p.points from pool_now p), 4) end,
        'value_per_point_without_would_be_excluded_cents',
          case when (select p.points - e.points from pool_now p, pool_excluded e) > 0
               then round(v_pool::numeric / (select p.points - e.points from pool_now p, pool_excluded e), 4) end,
        -- The casual quartile (lowest CP in the window): its share of the window's pool-eligible CP, now and without the would-be exclusions.
        'casual_quartile_share_pct', case when (select sum(q.pool_cp) from quartiles q) > 0
          then round(100 * (select sum(q.pool_cp) from quartiles q where q.q = 1) / (select sum(q.pool_cp) from quartiles q), 1) end,
        'casual_quartile_share_capped_pct', case when (select sum(q.pool_cp_capped) from quartiles q) > 0
          then round(100 * (select sum(q.pool_cp_capped) from quartiles q where q.q = 1) / (select sum(q.pool_cp_capped) from quartiles q), 1) end))
  );
end;
$$;
comment on function public.app_founder_pilot_concentration(timestamptz, timestamptz) is 'Founder (SP-UX-002 M5): the top 10% share and Gini of all CP and of pool-eligible CP in the window, weekly with the review flag (> 60%), and pool dilution (value per point now and without the would-be exclusions, the casual quartile''s share), labelled illustrative unless the unified economy is on with an open pool. Aggregates only; observation only.';

-- 5.4 Time to qualify: first crossings of the qualification target, derived from the ledger.
create function public.app_founder_time_to_qualify(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  w record;
  v_target integer := (sim.connection_settings()).qualification_target;
begin
  perform v_uid;
  select * into w from sim.pilot_window(p_from, p_to);
  return sim.pilot_meta(w.from_at, w.to_at, w.window_default) || (
    with running as (
      select l.member_id, l.created_at,
             sum(l.points) over (partition by l.member_id order by l.created_at, l.id) as total
      from sim.points_ledger l
      where sim.pilot_counted(l.member_id) and sim.counts_toward_qualification(l.id)),
    crossings as (
      select r.member_id, min(r.created_at) as crossed_at from running r where r.total >= v_target group by r.member_id),
    c as (
      select x.member_id, x.crossed_at, extract(epoch from x.crossed_at - a.granted_at) / 86400 as days
      from crossings x left join ops.member_access a on a.user_id = x.member_id
      where x.crossed_at >= w.from_at and x.crossed_at < w.to_at)
    select pg_catalog.jsonb_build_object(
      'qualification_target', v_target,
      'label', 'derived from the ledger: the first time standing, non-held CP reaches the target (no qualification row is written while the economy is off)',
      'crossings', (select count(*) from c),
      'days_from_membership', pg_catalog.jsonb_build_object(
        'p25', (select round(percentile_cont(0.25) within group (order by c.days)::numeric, 1) from c),
        'median', (select round(percentile_cont(0.5) within group (order by c.days)::numeric, 1) from c),
        'p75', (select round(percentile_cont(0.75) within group (order by c.days)::numeric, 1) from c)),
      -- The founder's review workload; review threshold (9.5): more than 5 crossings a week.
      'weekly', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('week_start', k.ws, 'crossings', k.n, 'review', k.n > 5) order by k.ws)
                          from (select ops.week_start(c.crossed_at) as ws, count(*) as n from c group by 1) k), '[]'::jsonb))
  );
end;
$$;
comment on function public.app_founder_time_to_qualify(timestamptz, timestamptz) is 'Founder (SP-UX-002 M5): members first crossing the qualification target (2,500 standing, non-held CP) per week, and the p25, median and p75 days from membership to crossing. Derived from the ledger; aggregates only; observation only.';

-- 5.5 Engagement against issuance: actions performed (recorded whether or not an award follows) against awards.
create function public.app_founder_engagement_vs_issuance(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  w record;
  v_tz text := (sim.connection_settings()).time_zone;
begin
  perform v_uid;
  select * into w from sim.pilot_window(p_from, p_to);
  return sim.pilot_meta(w.from_at, w.to_at, w.window_default) || (
    with performed as (
      select (e.occurred_at at time zone v_tz)::date as day,
             case e.name when 'post_saved' then 'save' when 'comment_added' then 'meaningful_comment' when 'post_reposted' then 'repost'
                         when 'post_liked' then 'like' when 'post_shared' then 'external_share' end as action,
             e.actor_id as member_id
      from sim.pilot_events(w.from_at, w.to_at) e
      where e.name in ('post_saved', 'comment_added', 'post_reposted', 'post_liked', 'post_shared')
      union all
      -- Qualified video completions: the session ended with an outcome other than not qualified, artificial or expired.
      select (v.finished_at at time zone v_tz)::date, 'video_completion', v.member_id
      from sim.video_sessions v
      where v.finished_at >= w.from_at and v.finished_at < w.to_at and sim.pilot_counted(v.member_id)
        and v.outcome in ('recognized', 'pending_review', 'limit_reached', 'already_rewarded')
      union all
      -- Share link opens by other signed-in members (what verifies a share).
      select (o.opened_at at time zone v_tz)::date, 'share_open', o.opener_id
      from sim.share_opens o
      where o.opened_at >= w.from_at and o.opened_at < w.to_at and sim.pilot_counted(o.opener_id)),
    awarded as (
      select (l.created_at at time zone v_tz)::date as day, l.action, count(*) as n, sum(l.points) as cp
      from sim.points_ledger l
      where l.created_at >= w.from_at and l.created_at < w.to_at and l.reverses is null and l.points > 0
        and l.source_key not like 'restored:%' and sim.pilot_counted(l.member_id)
      group by 1, 2),
    unrewarded as (
      select (u.created_at at time zone v_tz)::date as day, u.action, u.reason, count(*) as n
      from sim.unrewarded u
      where u.created_at >= w.from_at and u.created_at < w.to_at and sim.pilot_counted(u.member_id)
      group by 1, 2, 3),
    shadow as (
      select s.day, s.action, count(*) as n
      from sim.pilot_shadow(w.from_at, w.to_at) s
      where (s.would_exclude in ('daily_limit', 'daily_issuance_limit') and not s.aggregate_enforced)
         or (s.would_exclude = 'creator_daily_limit' and not s.creator_enforced)
      group by 1, 2),
    -- Points reversed (a separate series): every reversal, and those of an undone repost (repost-undone:).
    reversed as (
      select (l.created_at at time zone v_tz)::date as day, l.action, count(*) as n, -sum(l.points) as cp,
             count(*) filter (where l.source_key like 'repost-undone:%') as repost_undone
      from sim.points_ledger l
      where l.created_at >= w.from_at and l.created_at < w.to_at and l.status = 'reversal' and sim.pilot_counted(l.member_id)
      group by 1, 2),
    keys as (
      select p.day, p.action from performed p union select a.day, a.action from awarded a
      union select u.day, u.action from unrewarded u union select s.day, s.action from shadow s
      union select r.day, r.action from reversed r)
    select pg_catalog.jsonb_build_object(
      'label', 'performed: the event stream (written by triggers whether or not an award follows), video sessions and share opens; awarded: the ledger; would-be excluded: derived replay',
      'rows', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'day', k.day, 'action', k.action,
                 'performed', (select count(*) from performed p where p.day = k.day and p.action = k.action),
                 'awarded', coalesce((select a.n from awarded a where a.day = k.day and a.action = k.action), 0),
                 'awarded_cp', coalesce((select a.cp from awarded a where a.day = k.day and a.action = k.action), 0),
                 'unrewarded', coalesce((select pg_catalog.jsonb_object_agg(u.reason, u.n) from unrewarded u where u.day = k.day and u.action = k.action), '{}'::jsonb),
                 'would_be_excluded', coalesce((select s.n from shadow s where s.day = k.day and s.action = k.action), 0),
                 'reversed', coalesce((select pg_catalog.jsonb_build_object('count', r.n, 'cp', r.cp, 'repost_undone', r.repost_undone)
                                       from reversed r where r.day = k.day and r.action = k.action), '{}'::jsonb))
               order by k.day, k.action) from keys k), '[]'::jsonb),
      'days', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'day', d.day, 'actions', d.n, 'active_members', d.m,
                 'actions_per_active_member', case when d.m > 0 then round(d.n::numeric / d.m, 2) end) order by d.day)
               from (select p.day, count(*) as n, count(distinct p.member_id) as m from performed p group by p.day) d), '[]'::jsonb))
  );
end;
$$;
comment on function public.app_founder_engagement_vs_issuance(timestamptz, timestamptz) is 'Founder (SP-UX-002 M5): per day and action, actions performed (analytics.events, video sessions, share opens; recorded whether or not an award follows) against awards, unrewarded by reason, would-be exclusions and reversals (repost undos apart); actions per active member. Aggregates only; testers and the founder excluded.';

-- 5.6 Cohort trends: acquisition cohort by join week.
create function public.app_founder_cohort_trends(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  w record;
begin
  perform v_uid;
  select * into w from sim.pilot_window(p_from, p_to);
  return sim.pilot_meta(w.from_at, w.to_at, w.window_default) || (
    with members as (
      select a.user_id, a.acquisition_cohort as cohort, ops.week_start(a.granted_at) as join_week
      from ops.member_access a where a.cohort not in ('tester', 'founder') and a.granted_at < w.to_at),
    activity as (
      select e.actor_id as member_id, ops.week_start(e.occurred_at) as ws, count(*) as n
      from sim.pilot_events(null, w.to_at) e where e.actor_id is not null
      group by 1, 2),
    cp as (
      select l.member_id, ops.week_start(l.created_at) as ws, sum(l.points) as cp
      from sim.points_ledger l where l.created_at < w.to_at and sim.counts_toward_qualification(l.id)
      group by 1, 2),
    groups as (
      select m.cohort, m.join_week, count(*) as members, array_agg(m.user_id) as ids from members m
      where m.join_week >= ops.week_start(w.from_at) - interval '8 weeks' group by 1, 2),
    -- CP quartile in week n (members with CP that week) against any activity in week n + 1.
    qweeks as (
      select c.member_id, c.ws, pg_catalog.ntile(4) over (partition by c.ws order by c.cp) as q,
             exists (select 1 from activity a where a.member_id = c.member_id and a.ws = c.ws + interval '1 week') as active_next
      from cp c join members m on m.user_id = c.member_id
      where c.ws >= ops.week_start(w.from_at) and c.ws + interval '1 week' < w.to_at)
    select pg_catalog.jsonb_build_object(
      'cohorts', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                   'acquisition_cohort', g.cohort, 'join_week', g.join_week, 'members', g.members,
                   'weekly_active_rate_pct', (select pg_catalog.jsonb_agg(case when g.join_week + pg_catalog.make_interval(weeks => wk.k) < w.to_at
                                                 then round(100.0 * (select count(distinct a.member_id) from activity a
                                                                     where a.member_id = any (g.ids) and a.ws = g.join_week + pg_catalog.make_interval(weeks => wk.k)) / g.members, 1) end
                                                 order by wk.k)
                                               from pg_catalog.generate_series(1, 8) wk (k)),
                   'actions_per_member', round((select coalesce(sum(a.n), 0) from activity a where a.member_id = any (g.ids) and a.ws >= ops.week_start(w.from_at))::numeric / g.members, 2),
                   'cp_per_member', round((select coalesce(sum(c.cp), 0) from cp c where c.member_id = any (g.ids) and c.ws >= ops.week_start(w.from_at))::numeric / g.members, 1),
                   'north_star_pairs', (select count(*) from ops.connections(w.from_at, w.to_at) x where not x.test and x.consumer = any (g.ids)))
                 order by g.cohort, g.join_week) from groups g), '[]'::jsonb),
      'weeks_note', 'weekly_active_rate_pct[n-1] is the share of the cohort with any recorded action in join week + n; null for weeks not yet reached',
      'cp_quartile_vs_next_week_activity', pg_catalog.jsonb_build_object(
        'label', 'correlation only, not causation',
        'quartiles', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                       'quartile', q.q, 'member_weeks', q.n, 'active_next_week_pct', round(100.0 * q.a / q.n, 1)) order by q.q)
                     from (select qw.q, count(*) as n, count(*) filter (where qw.active_next) as a from qweeks qw group by qw.q) q), '[]'::jsonb)))
  );
end;
$$;
comment on function public.app_founder_cohort_trends(timestamptz, timestamptz) is 'Founder (SP-UX-002 M5): by acquisition cohort and join week, weekly active rate in weeks 1 to 8, actions and CP per member and North Star pairs; CP quartile in week n against activity in week n + 1 (correlation only, not causation). Aggregates only; testers and the founder excluded.';

-- 5.7 Abnormal patterns: indicator rows for review. Observation only: nothing is flagged, held or changed.
create function public.app_founder_pilot_patterns(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  w record;
  v_conn sim.connection_rules := sim.connection_settings();
begin
  perform v_uid;
  select * into w from sim.pilot_window(p_from, p_to);
  return sim.pilot_meta(w.from_at, w.to_at, w.window_default) || (
    with acts as (
      select e.actor_id, e.creator_id, e.occurred_at, (e.occurred_at at time zone v_conn.time_zone)::date as day
      from sim.pilot_events(w.from_at, w.to_at) e
      where e.name in ('post_saved', 'comment_added', 'post_reposted', 'post_liked', 'post_shared')
        and e.creator_id is not null and e.actor_id is not null and e.actor_id <> e.creator_id),
    awards as (
      select l.member_id, l.points, l.created_at, (l.created_at at time zone v_conn.time_zone)::date as day
      from sim.points_ledger l
      where l.created_at >= w.from_at and l.created_at < w.to_at and l.reverses is null and l.points > 0
        and l.source_key not like 'restored:%' and sim.pilot_counted(l.member_id)
        and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share', 'original_post')),
    member_days as (select a.member_id, a.day, sum(a.points) as cp, count(*) as n from awards a group by 1, 2),
    p99 as (select percentile_cont(0.99) within group (order by md.cp) as v from member_days md),
    hourly as (select a.member_id, a.day, max(h.n) as n
               from awards a cross join lateral (select count(*) as n from awards b
                                                 where b.member_id = a.member_id and b.created_at >= a.created_at and b.created_at < a.created_at + interval '1 hour') h
               group by 1, 2),
    pair_days as (select a.actor_id, a.creator_id, a.day, count(*) as n from acts a group by 1, 2, 3),
    rings as (select x.actor_id as a, x.creator_id as b, x.day, x.n as ab, y.n as ba
              from pair_days x join pair_days y on y.actor_id = x.creator_id and y.creator_id = x.actor_id and y.day = x.day
              where x.n >= 5 and y.n >= 5 and x.actor_id < x.creator_id),
    mutual as (select distinct x.actor_id as a, x.creator_id as b from acts x
               where exists (select 1 from acts y where y.actor_id = x.creator_id and y.creator_id = x.actor_id)),
    triangles as (select m1.a, m1.b, m2.b as c from mutual m1 join mutual m2 on m2.a = m1.b join mutual m3 on m3.a = m2.b and m3.b = m1.a
                  where m1.a < m1.b and m1.b < m2.b),
    bursts as (select a.actor_id, a.day, max(b.n) as n
               from acts a cross join lateral (select count(*) as n from acts c
                                               where c.actor_id = a.actor_id and c.occurred_at >= a.occurred_at and c.occurred_at < a.occurred_at + interval '10 minutes') b
               group by 1, 2 having max(b.n) >= 20),
    texts as (select c.author_id, c.created_at, pg_catalog.md5(sim.normalized_text(c.body)) as h
              from social.comments c
              where c.created_at >= w.from_at - interval '7 days' and c.created_at < w.to_at and sim.pilot_counted(c.author_id)
                and char_length(sim.normalized_text(c.body)) > 0),
    -- A text hash used at least 3 times within some 7 days (ending in the window) by at least 2 accounts.
    identical as (select t.h, count(*) as n, count(distinct t.author_id) as accounts
                  from texts t
                  group by t.h
                  having count(distinct t.author_id) >= 2
                     and exists (select 1 from texts a where a.h = t.h and a.created_at >= w.from_at
                                 and (select count(*) from texts b where b.h = a.h and b.created_at > a.created_at - interval '7 days'
                                                                    and b.created_at <= a.created_at) >= 3)),
    young as (select a.actor_id, a.creator_id, count(*) as n,
                     sum(count(*)) over (partition by a.actor_id) as total
              from acts a join ops.member_access m on m.user_id = a.actor_id
              where a.occurred_at < m.granted_at + interval '14 days'
              group by 1, 2),
    newconc as (select y.creator_id, count(*) as accounts from young y where y.n >= 0.8 * y.total group by 1 having count(*) >= 3),
    undos as (select e.actor_id, (e.occurred_at at time zone v_conn.time_zone)::date as day, count(*) as n
              from sim.pilot_events(w.from_at, w.to_at) e
              where e.name = 'post_unreposted' and e.actor_id is not null
              group by 1, 2 having count(*) >= 5),
    single as (select a.actor_id, min(a.creator_id::text)::uuid as creator_id, count(*) as n
               from acts a group by a.actor_id
               having count(distinct a.creator_id) = 1 and count(*) >= 5),
    rows_ as (
      select 'abnormal_volume' as indicator, md.member_id as m, null::uuid as o, md.day::text as win,
             md.cp as metric,
             pg_catalog.format('cohort p99 %s CP a day; 3x the shadow cap %s CP', round((select p.v from p99 p)::numeric, 1), 3 * v_conn.daily_issuance_cap) as threshold,
             concat_ws('; ', case when md.cp > (select p.v from p99 p) and (select count(*) from member_days) >= 20 then 'above the cohort p99' end,
                             case when md.cp > 3 * v_conn.daily_issuance_cap then 'more than 3x the shadow cap' end,
                             case when coalesce(h.n, 0) > 60 then pg_catalog.format('%s awards in one hour', h.n) end) as reason,
             pg_catalog.jsonb_build_object('awards', md.n, 'max_awards_in_an_hour', coalesce(h.n, 0)) as context
      from member_days md left join hourly h on h.member_id = md.member_id and h.day = md.day
      where (md.cp > (select p.v from p99 p) and (select count(*) from member_days) >= 20) or md.cp > 3 * v_conn.daily_issuance_cap or coalesce(h.n, 0) > 60
      union all
      select 'reciprocity_ring', r.a, r.b, r.day::text, least(r.ab, r.ba), 'each at least 5 actions on the other''s posts within a day',
             'mutual engagement pair', pg_catalog.jsonb_build_object('a_to_b', r.ab, 'b_to_a', r.ba)
      from rings r where sim.pilot_counted(r.a) and sim.pilot_counted(r.b)
      union all
      select 'reciprocity_ring', t.a, t.b, 'window', 3, '3 or more members all mutual', 'mutual triangle',
             pg_catalog.jsonb_build_object('third', (select p.username from public.profiles p where p.id = t.c))
      from triangles t where sim.pilot_counted(t.a) and sim.pilot_counted(t.b) and sim.pilot_counted(t.c)
      union all
      select 'burst', b.actor_id, null, b.day::text, b.n, 'at least 20 actions in 10 minutes', 'burst of actions', '{}'::jsonb
      from bursts b where sim.pilot_counted(b.actor_id)
      union all
      select 'identical_comments', null, null, 'window (7-day spans)', i.n, 'same normalised text at least 3 times across accounts in 7 days',
             'repeated comment text', pg_catalog.jsonb_build_object('text_hash', i.h, 'accounts', i.accounts)
      from identical i
      union all
      select 'new_account_concentration', n.creator_id, null, 'window', n.accounts,
             'at least 3 accounts under 14 days old with 80% or more of their actions on one creator', 'new accounts concentrating on one creator', '{}'::jsonb
      from newconc n
      union all
      select 'single_target', s.actor_id, s.creator_id, 'window', s.n, 'every action on one creator, no posts, no other follows',
             'single-target account', pg_catalog.jsonb_build_object('actions', s.n)
      from single s
      where sim.pilot_counted(s.actor_id)
        and not exists (select 1 from social.posts p where p.author_id = s.actor_id)
        and not exists (select 1 from social.follows f where f.follower_id = s.actor_id and f.creator_id <> s.creator_id)
      union all
      select 'repeated_repost_undo', u.actor_id, null, u.day::text, u.n, 'at least 5 reposts undone in a day', 'repeated repost and undo',
             pg_catalog.jsonb_build_object('undone', u.n)
      from undos u)
    select pg_catalog.jsonb_build_object(
      'label', 'observation only: nothing is flagged, held, restricted or reinstated automatically; concentrated engagement alone is never treated as suspicious',
      'indicators', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                       'indicator', x.indicator, 'username', mp.username, 'other', op.username, 'window', x.win,
                       'metric', x.metric, 'threshold', x.threshold, 'reason', x.reason, 'context', x.context)
                     order by x.indicator, x.win, mp.username)
                     from (select * from rows_ limit 500) x
                     left join public.profiles mp on mp.id = x.m
                     left join public.profiles op on op.id = x.o), '[]'::jsonb))
  );
end;
$$;
comment on function public.app_founder_pilot_patterns(timestamptz, timestamptz) is 'Founder (SP-UX-002 M5, decisions D13 and D14): indicator rows {indicator, username, other, window, metric, threshold, reason, context} for abnormal volume, reciprocity rings, bursts, identical comment text (hash and count, never the text), new accounts concentrating on one creator, single-target accounts and repeated repost and undo. Derived on read; observation only, never an automatic flag, hold, restriction or reinstatement.';

-- 5.8 Operations: rows written per day (function call volume is not measured: track_functions is off).
create function public.app_founder_pilot_operations(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_founder();
  w record;
  v_tz text := (sim.connection_settings()).time_zone;
  v_start timestamptz := ops.pilot_starts_at();
begin
  perform v_uid;
  select * into w from sim.pilot_window(p_from, p_to);
  return sim.pilot_meta(w.from_at, w.to_at, w.window_default) || (
    with t as (
      select 'points_ledger' as source, (l.created_at at time zone v_tz)::date as day, l.created_at as at from sim.points_ledger l
      where l.created_at >= least(w.from_at, coalesce(v_start, w.from_at)) and l.created_at < w.to_at
      union all
      select 'unrewarded', (u.created_at at time zone v_tz)::date, u.created_at from sim.unrewarded u
      where u.created_at >= least(w.from_at, coalesce(v_start, w.from_at)) and u.created_at < w.to_at
      union all
      select 'events', (e.occurred_at at time zone v_tz)::date, e.occurred_at from sim.pilot_events(least(w.from_at, coalesce(v_start, w.from_at)), w.to_at, false) e
      union all
      select 'video_sessions', (v.started_at at time zone v_tz)::date, v.started_at from sim.video_sessions v
      where v.started_at >= least(w.from_at, coalesce(v_start, w.from_at)) and v.started_at < w.to_at
      union all
      select 'integrity_flags', (f.created_at at time zone v_tz)::date, f.created_at from sim.integrity_flags f
      where f.created_at >= least(w.from_at, coalesce(v_start, w.from_at)) and f.created_at < w.to_at),
    -- The baseline: rows a day in pilot week 1 (from the pilot start, else the window start).
    base as (select count(*)::numeric / 7 as per_day from t
             where t.at >= coalesce(v_start, w.from_at) and t.at < coalesce(v_start, w.from_at) + interval '7 days')
    select pg_catalog.jsonb_build_object(
      'function_calls', 'not measured (track_functions is off); rows written are the proxy',
      'baseline', pg_catalog.jsonb_build_object('label', case when v_start is not null then 'pilot week 1' else 'first 7 days of the window' end,
                                                'rows_per_day', round((select b.per_day from base b), 1)),
      'days', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'day', x.day, 'rows', x.rows, 'by_source', x.by_source,
                 -- Review threshold (9.5): more than twice the baseline.
                 'review', (select b.per_day from base b) > 0 and x.rows > 2 * (select b.per_day from base b)) order by x.day)
               from (select t.day, sum(t.c) as rows, pg_catalog.jsonb_object_agg(t.source, t.c) as by_source
                     from (select t.day, t.source, count(*) as c from t where t.at >= w.from_at group by 1, 2) t
                     group by t.day) x), '[]'::jsonb))
  );
end;
$$;
comment on function public.app_founder_pilot_operations(timestamptz, timestamptz) is 'Founder (SP-UX-002 M5): rows written per day (ledger, unrewarded, events, video sessions, integrity flags) against the pilot week 1 baseline, with the review flag (> 2x). Function call volume is not measured (track_functions is off). Aggregates only.';

-- Privileges: the founder functions are for members (the founder check is inside); never visitors.
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.app_founder_pilot_caps(timestamptz, timestamptz)',
    'public.app_founder_creator_cap(timestamptz, timestamptz)',
    'public.app_founder_pilot_concentration(timestamptz, timestamptz)',
    'public.app_founder_time_to_qualify(timestamptz, timestamptz)',
    'public.app_founder_engagement_vs_issuance(timestamptz, timestamptz)',
    'public.app_founder_cohort_trends(timestamptz, timestamptz)',
    'public.app_founder_pilot_patterns(timestamptz, timestamptz)',
    'public.app_founder_pilot_operations(timestamptz, timestamptz)'
  ] loop
    execute pg_catalog.format('revoke all on function %s from public, anon', f);
    execute pg_catalog.format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
