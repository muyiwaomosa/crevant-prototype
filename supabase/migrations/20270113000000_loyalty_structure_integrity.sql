-- SP-MVP-EXT-001 round 3 stream L: loyalty structure and integrity governance
-- (founder direction Dec 3, third message, sections 2 and 4). HELD from member
-- Production with the C2 engine (20270110000000) it changes. Foundations only:
-- the clique_loyalty switch stays off, loyalty-v0 stays in force, and every
-- value below is illustrative and NOT APPROVED.
--
-- What it changes in the C2 engine (20270110000000 is not edited; the
-- functions it replaces are restored exactly by
-- scripts/db/staging-rollback-loyalty-structure.sql):
--
--   1. Weekly consistency reflects previously established consistency
--      (direction 2: "cannot be earned simply by opening one post"). A
--      period's credit now counts only qualified reading sessions made BEFORE
--      the reading being decided (sim.loyalty_progress: strictly earlier), so
--      the reading that triggers a weekly bonus can never be the one that
--      established the credited week it pays for. A reading whose award was
--      held for an integrity review, declined, refused for a confirmed finding
--      or reversed by the founder establishes nothing
--      (sim.loyalty_qualification_counts). Opens, short views, likes,
--      comments, saves and reposts never reach it (only
--      sim.reading_qualifications does).
--   2. The replacement cooldown's safety exceptions cannot be used to cycle
--      Clique slots (sim.loyalty_safety_exempt, used by sim.loyalty_slot): a
--      removal costs no slot when the creator blocked the member or was
--      suspended (outside the member's control), or when the member blocked or
--      reported the creator at the time of the removal (within
--      safety_report_window_hours either side, and known by then). A
--      member-initiated exception no longer holds once the member adds that
--      creator back (the removal then cools from its own time), and at most
--      safety_exempt_max of them count in safety_exempt_window_days (further
--      ones cool like an ordinary removal). Safety actions and removals are
--      never blocked; a mute is not a removal and keeps its slot.
--   3. loyalty-eb2 is the staging candidate and loyalty-v0 the fallback
--      (sim.loyalty_config_roles). Nothing here puts a configuration in force.
--      The candidate goes in force only through
--      ops.set_loyalty_candidate_in_force with the typed phrase
--      'PUT loyalty-eb2 IN FORCE', by the founder or a delegate, recorded; the
--      fallback through ops.set_loyalty_fallback_in_force.
--   4. Emergency and configuration controls are founder controlled or
--      explicitly delegated, audited and time limited:
--        * every change (ops.set_loyalty_config, ops.set_loyalty_emergency and
--          the functions here) must name the founder's actor or a delegate the
--          founder recorded with a scope and an expiry of at most 90 days
--          (sim.loyalty_authority_events, ops.set_loyalty_delegate); the
--          authority is recorded on the control event;
--        * sim.loyalty_settings and sim.loyalty_emergency change only in the
--          same transaction as a matching recorded control event (no silent
--          change by a direct update);
--        * an emergency control carries a review date at most max_days ahead
--          (14, illustrative) and lapses on it unless renewed with a reason;
--          the engine and the member summary use the effective state
--          (sim.loyalty_emergency_effective);
--        * a review hold resolves on its due date if nobody decided it:
--          released when no finding was confirmed, declined when one was
--          (sim.loyalty_expire_holds, run on each award for the member and by
--          the scheduled step), so nothing stays pending indefinitely.
--   5. Reciprocity and legitimate volume can never hold on their own, in any
--      configuration (constraint loyalty_configs_never_alone): reciprocal
--      engagement, pair concentration and consumption velocity are never
--      strong signals, consumption velocity is never corroborating, and
--      reciprocal engagement and pair concentration are one family.
--
-- Privacy and separation as C2: function-only tables (no grants), nothing here
-- is callable by members or visitors, no classification, taxonomy or focus
-- read, the legacy gam2-v1 ledger and the existing reward controls are not
-- written. docs/sp-mvp-ext-001/22-INTEGRITY-SIGNALS.md documents the signals
-- and the governance.

-- ---------------------------------------------------------------------------
-- 1. Configuration: the safety exception limits (illustrative, not approved) and
--    the integrity rule no configuration may break.

alter table sim.loyalty_configs
  add column safety_report_window_hours integer not null default 24 check (safety_report_window_hours between 1 and 720),
  add column safety_exempt_max integer not null default 3 check (safety_exempt_max between 0 and 100),
  add column safety_exempt_window_days integer not null default 30 check (safety_exempt_window_days between 1 and 365);
comment on column sim.loyalty_configs.safety_report_window_hours is 'A report or block counts as the reason for a Clique removal when made within this many hours of it, either side (illustrative, not approved).';
comment on column sim.loyalty_configs.safety_exempt_max is 'At most this many member-initiated safety removals (a block or report by the member) in safety_exempt_window_days cost no Clique slot; further ones cool like an ordinary removal (illustrative, not approved).';
comment on column sim.loyalty_configs.safety_exempt_window_days is 'The rolling window for safety_exempt_max (illustrative, not approved).';

alter table sim.loyalty_configs add constraint loyalty_configs_never_alone check (
  not (integrity_strong_kinds && array['reciprocal_engagement', 'pair_concentration', 'consumption_velocity']::text[])
  and not (integrity_signal_families ? 'consumption_velocity')
  and (not (integrity_signal_families ? 'reciprocal_engagement') or not (integrity_signal_families ? 'pair_concentration')
       or integrity_signal_families ->> 'reciprocal_engagement' = integrity_signal_families ->> 'pair_concentration'));

-- ---------------------------------------------------------------------------
-- 2. The staging candidate and the fallback (designations, not activation).

create table sim.loyalty_config_roles (
  version       text primary key references sim.loyalty_configs (version),
  role          text not null unique check (role in ('staging_candidate', 'fallback')),
  designated_by text not null default 'migration',
  reason        text not null check (char_length(reason) between 3 and 300),
  designated_at timestamptz not null default pg_catalog.now()
);
comment on table sim.loyalty_config_roles is 'SP-MVP-EXT-001 round 3: which configuration is the staging candidate (put in force only by ops.set_loyalty_candidate_in_force, a typed phrase, the founder or a delegate, recorded) and which is the fallback. A designation is not approval and never activates anything. Append-only.';
create trigger loyalty_config_roles_append_only before update or delete on sim.loyalty_config_roles
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();
insert into sim.loyalty_config_roles (version, role, reason) values
  ('loyalty-eb2', 'staging_candidate', 'Founder direction Dec 3 (third message) 2: EB2 approved in principle for staging validation; values not approved'),
  ('loyalty-v0', 'fallback', 'The seeded configuration in force since 20270110000000; values not approved');

-- ---------------------------------------------------------------------------
-- 3. Authority: the founder's actor and the founder's delegations.

create table sim.loyalty_authority_events (
  id         bigint generated always as identity primary key,
  kind       text not null check (kind in ('founder', 'grant', 'revoke')),
  actor      text not null check (actor ~ '^[a-z][a-z0-9._-]{1,39}$'),
  scope      text check (scope in ('config', 'emergency', 'all')),
  expires_at timestamptz,
  by_actor   text not null check (char_length(by_actor) between 3 and 40),
  reason     text not null check (char_length(reason) between 3 and 300),
  created_at timestamptz not null default pg_catalog.now(),
  constraint loyalty_authority_grant check (kind <> 'grant' or (scope is not null and expires_at is not null and expires_at > created_at
                                                                and expires_at <= created_at + interval '90 days')),
  constraint loyalty_authority_founder check (kind <> 'founder' or scope = 'all')
);
comment on table sim.loyalty_authority_events is 'Who may change the loyalty configuration in force and the emergency controls (founder direction Dec 3, third message, 4): the founder''s actor name (kind founder, the latest one counts) and the founder''s delegations (grant: a scope and an expiry of at most 90 days; revoke). A delegate cannot delegate. Append-only.';
create trigger loyalty_authority_events_append_only before update or delete on sim.loyalty_authority_events
for each row when (pg_trigger_depth() = 0) execute function sim.ledger_is_append_only();
insert into sim.loyalty_authority_events (kind, actor, scope, by_actor, reason)
values ('founder', 'founder', 'all', 'migration', 'The founder''s actor name for the loyalty controls (SQL editor, owner only)');

alter table sim.loyalty_control_events
  add column txid bigint not null default pg_catalog.txid_current(),
  add column authority text check (authority in ('founder', 'delegate'));
comment on column sim.loyalty_control_events.authority is 'Whether the actor acted as the founder or as a recorded delegate (null before 20270113000000).';

do $$
declare
  t text;
begin
  foreach t in array array['sim.loyalty_config_roles', 'sim.loyalty_authority_events'] loop
    execute pg_catalog.format('alter table %s enable row level security', t);
    execute pg_catalog.format('revoke all on table %s from public, anon, authenticated', t);
  end loop;
end $$;

-- The actor's authority for a scope now: founder, delegate, or null.
create function sim.loyalty_actor_authority(p_actor text, p_scope text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_actor = (select e.actor from sim.loyalty_authority_events e where e.kind = 'founder' order by e.id desc limit 1) then 'founder'
    when p_scope in ('config', 'emergency') and exists (
           select 1 from sim.loyalty_authority_events g
           where g.kind = 'grant' and g.actor = p_actor and g.scope in (p_scope, 'all') and g.expires_at > pg_catalog.now()
             and not exists (select 1 from sim.loyalty_authority_events r where r.kind = 'revoke' and r.actor = p_actor and r.id > g.id)) then 'delegate'
  end;
$$;
revoke all on function sim.loyalty_actor_authority(text, text) from public, anon, authenticated;

create function ops.set_loyalty_delegate(p_founder text, p_delegate text, p_scope text, p_days integer, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if sim.loyalty_actor_authority(p_founder, 'all') is distinct from 'founder' then
    raise exception 'not_authorized' using errcode = 'P0001', detail = 'Only the founder may delegate the loyalty controls.';
  end if;
  if p_delegate is null or p_delegate !~ '^[a-z][a-z0-9._-]{1,39}$' or p_delegate = p_founder
     or p_scope is null or p_scope not in ('config', 'emergency', 'all') or p_days is null or p_days not between 1 and 90
     or char_length(pg_catalog.btrim(coalesce(p_reason, ''))) not between 3 and 300 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into sim.loyalty_authority_events (kind, actor, scope, expires_at, by_actor, reason)
  values ('grant', p_delegate, p_scope, pg_catalog.now() + pg_catalog.make_interval(days => p_days), p_founder, pg_catalog.btrim(p_reason));
end;
$$;
revoke all on function ops.set_loyalty_delegate(text, text, text, integer, text) from public, anon, authenticated;
comment on function ops.set_loyalty_delegate(text, text, text, integer, text) is 'SQL editor, founder only: delegates the loyalty controls (config, emergency or all) to an actor for 1 to 90 days, with a reason, recorded in sim.loyalty_authority_events. A delegate cannot delegate.';

create function ops.set_loyalty_delegate_revoked(p_founder text, p_delegate text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if sim.loyalty_actor_authority(p_founder, 'all') is distinct from 'founder' then
    raise exception 'not_authorized' using errcode = 'P0001', detail = 'Only the founder may revoke a delegation.';
  end if;
  if p_delegate is null or p_delegate !~ '^[a-z][a-z0-9._-]{1,39}$' or char_length(pg_catalog.btrim(coalesce(p_reason, ''))) not between 3 and 300 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into sim.loyalty_authority_events (kind, actor, by_actor, reason) values ('revoke', p_delegate, p_founder, pg_catalog.btrim(p_reason));
end;
$$;
revoke all on function ops.set_loyalty_delegate_revoked(text, text, text) from public, anon, authenticated;
comment on function ops.set_loyalty_delegate_revoked(text, text, text) is 'SQL editor, founder only: ends a delegation of the loyalty controls at once, with a reason, recorded.';

-- ---------------------------------------------------------------------------
-- 4. Emergency controls: a review date and the effective state.

alter table sim.loyalty_emergency
  add column review_by timestamptz,
  add column max_days integer not null default 14 check (max_days between 1 and 90);
comment on column sim.loyalty_emergency.review_by is 'While any emergency control is on: the date it lapses unless the founder or a delegate renews it with a reason (at most max_days ahead). Null while every control is off.';
comment on column sim.loyalty_emergency.max_days is 'The longest an emergency control lasts without a renewal (illustrative, not approved). Changed only by a reviewed migration.';
-- A control already on (never on a fresh database) gets the longest review date.
update sim.loyalty_emergency set review_by = pg_catalog.now() + pg_catalog.make_interval(days => max_days)
where id and (earning_paused or bonus_paused or aggregate_daily_points is not null or creator_daily_points is not null);

-- The emergency controls as they apply now: a lapsed control is off.
create function sim.loyalty_emergency_effective()
returns sim.loyalty_emergency
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v sim.loyalty_emergency;
begin
  select * into v from sim.loyalty_emergency e where e.id;
  if v.review_by is not null and v.review_by <= pg_catalog.now() then
    v.earning_paused := false;
    v.bonus_paused := false;
    v.aggregate_daily_points := null;
    v.creator_daily_points := null;
  end if;
  return v;
end;
$$;
revoke all on function sim.loyalty_emergency_effective() from public, anon, authenticated;

-- Every control event: the actor must be the founder or a delegate for that scope (recorded on the event); an
-- emergency event that turns a control on carries its review date.
create function sim.loyalty_control_authority()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max integer;
  v_review timestamptz;
begin
  new.authority := sim.loyalty_actor_authority(new.actor, case new.setting when 'emergency' then 'emergency' else 'config' end);
  if new.authority is null then
    raise exception 'not_authorized' using errcode = 'P0001',
      detail = 'Only the founder or a delegate the founder recorded (ops.set_loyalty_delegate, with an expiry) may change the loyalty configuration in force or the emergency controls.';
  end if;
  new.txid := pg_catalog.txid_current();
  if new.setting = 'emergency' and ((new.value ->> 'earning_paused')::boolean or (new.value ->> 'bonus_paused')::boolean
                                    or new.value ->> 'aggregate_daily_points' is not null or new.value ->> 'creator_daily_points' is not null) then
    select e.max_days into v_max from sim.loyalty_emergency e where e.id;
    v_review := coalesce((new.value ->> 'review_by')::timestamptz, pg_catalog.now() + pg_catalog.make_interval(days => v_max));
    if v_review <= pg_catalog.now() or v_review > pg_catalog.now() + pg_catalog.make_interval(days => v_max) then
      raise exception 'invalid_review_date' using errcode = 'P0001',
        detail = pg_catalog.format('An emergency control needs a review date within %s days.', v_max);
    end if;
    new.value := new.value || pg_catalog.jsonb_build_object('review_by', v_review);
  elsif new.setting = 'emergency' then
    new.value := new.value - 'review_by';
  end if;
  return new;
end;
$$;
revoke all on function sim.loyalty_control_authority() from public, anon, authenticated;
create trigger loyalty_control_events_authority before insert on sim.loyalty_control_events
for each row execute function sim.loyalty_control_authority();

-- The version in force and the emergency controls change only with a matching control event in the same transaction.
create function sim.loyalty_control_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ev sim.loyalty_control_events;
begin
  select * into v_ev from sim.loyalty_control_events e
  where e.txid = pg_catalog.txid_current() and e.setting = case tg_table_name when 'loyalty_settings' then 'config_version' else 'emergency' end
  order by e.id desc limit 1;
  if not found then
    raise exception 'loyalty_control_unrecorded' using errcode = 'P0001',
      detail = 'Change the loyalty controls only with their recorded functions (ops.set_loyalty_*), by the founder or a delegate.';
  end if;
  if tg_table_name = 'loyalty_settings' then
    if new.config_version is distinct from v_ev.value #>> '{}' then
      raise exception 'loyalty_control_mismatch' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.max_days is distinct from old.max_days or new.activation_authority is distinct from old.activation_authority
     or new.thresholds_approved is distinct from old.thresholds_approved then
    raise exception 'loyalty_control_fixed' using errcode = 'P0001', detail = 'The review limit, activation authority and approval change only by a reviewed migration.';
  end if;
  if new.earning_paused is distinct from (v_ev.value ->> 'earning_paused')::boolean
     or new.bonus_paused is distinct from (v_ev.value ->> 'bonus_paused')::boolean
     or new.aggregate_daily_points is distinct from (v_ev.value ->> 'aggregate_daily_points')::integer
     or new.creator_daily_points is distinct from (v_ev.value ->> 'creator_daily_points')::integer then
    raise exception 'loyalty_control_mismatch' using errcode = 'P0001';
  end if;
  new.review_by := (v_ev.value ->> 'review_by')::timestamptz;
  return new;
end;
$$;
revoke all on function sim.loyalty_control_guard() from public, anon, authenticated;
create trigger loyalty_settings_guard before update on sim.loyalty_settings
for each row execute function sim.loyalty_control_guard();
create trigger loyalty_emergency_guard before update on sim.loyalty_emergency
for each row execute function sim.loyalty_control_guard();

-- The emergency controls with an explicit review date (renewal is the same call with a new date and a reason).
create function ops.set_loyalty_emergency_until(p_actor text, p_reason text, p_earning_paused boolean, p_bonus_paused boolean,
                                                p_aggregate_daily_points integer, p_creator_daily_points integer, p_review_by timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_earning_paused is null or p_bonus_paused is null then
    raise exception 'invalid emergency setting' using errcode = 'P0001';
  end if;
  insert into sim.loyalty_control_events (setting, value, actor, reason)
  values ('emergency', pg_catalog.jsonb_build_object('earning_paused', p_earning_paused, 'bonus_paused', p_bonus_paused,
                                                     'aggregate_daily_points', p_aggregate_daily_points,
                                                     'creator_daily_points', p_creator_daily_points, 'review_by', p_review_by),
          p_actor, pg_catalog.btrim(coalesce(p_reason, '')));
  update sim.loyalty_emergency set earning_paused = p_earning_paused, bonus_paused = p_bonus_paused,
         aggregate_daily_points = p_aggregate_daily_points, creator_daily_points = p_creator_daily_points,
         updated_at = pg_catalog.now(), updated_by = p_actor
  where id;
end;
$$;
revoke all on function ops.set_loyalty_emergency_until(text, text, boolean, boolean, integer, integer, timestamptz) from public, anon, authenticated;
comment on function ops.set_loyalty_emergency_until(text, text, boolean, boolean, integer, integer, timestamptz) is 'SQL editor, founder or delegate: the loyalty emergency controls with a review date (at most max_days ahead; null: the longest). On that date they lapse unless renewed (the same call, a new date and a reason). Recorded with the actor, authority and reason. Never an integrity hold.';

-- ---------------------------------------------------------------------------
-- 5. Putting the candidate or the fallback in force (explicit operator steps).

create function ops.set_loyalty_candidate_in_force(p_actor text, p_reason text, p_confirm text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version text := (select r.version from sim.loyalty_config_roles r where r.role = 'staging_candidate');
begin
  if v_version is null then
    raise exception 'no_candidate' using errcode = 'P0001';
  end if;
  if p_confirm is distinct from 'PUT ' || v_version || ' IN FORCE' then
    raise exception 'confirmation_required' using errcode = 'P0001', detail = pg_catalog.format('Type the phrase: PUT %s IN FORCE', v_version);
  end if;
  perform pg_catalog.set_config('crevant.loyalty_candidate_confirmed', v_version, true);
  perform ops.set_loyalty_config(v_version, p_actor, p_reason);
  perform pg_catalog.set_config('crevant.loyalty_candidate_confirmed', '', true);
end;
$$;
revoke all on function ops.set_loyalty_candidate_in_force(text, text, text) from public, anon, authenticated;
comment on function ops.set_loyalty_candidate_in_force(text, text, text) is 'SQL editor, founder or delegate (config): puts the staging candidate (loyalty-eb2) in force, only with the typed phrase PUT <version> IN FORCE and a reason, recorded. Never approves its values; the clique_loyalty switch is separate.';

create function ops.set_loyalty_fallback_in_force(p_actor text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version text := (select r.version from sim.loyalty_config_roles r where r.role = 'fallback');
begin
  if v_version is null then
    raise exception 'no_fallback' using errcode = 'P0001';
  end if;
  perform ops.set_loyalty_config(v_version, p_actor, p_reason);
end;
$$;
revoke all on function ops.set_loyalty_fallback_in_force(text, text) from public, anon, authenticated;
comment on function ops.set_loyalty_fallback_in_force(text, text) is 'SQL editor, founder or delegate (config): puts the fallback (loyalty-v0) back in force, with a reason, recorded.';

-- The candidate never goes in force by ops.set_loyalty_config alone: only through ops.set_loyalty_candidate_in_force.
create function sim.loyalty_candidate_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.setting = 'config_version'
     and exists (select 1 from sim.loyalty_config_roles r where r.role = 'staging_candidate' and r.version = new.value #>> '{}')
     and coalesce(pg_catalog.current_setting('crevant.loyalty_candidate_confirmed', true), '') is distinct from new.value #>> '{}' then
    raise exception 'confirmation_required' using errcode = 'P0001',
      detail = 'The staging candidate goes in force only with ops.set_loyalty_candidate_in_force and its typed phrase.';
  end if;
  return new;
end;
$$;
revoke all on function sim.loyalty_candidate_guard() from public, anon, authenticated;
create trigger loyalty_control_events_candidate before insert on sim.loyalty_control_events
for each row execute function sim.loyalty_candidate_guard();

-- ---------------------------------------------------------------------------
-- 6. The replacement cooldown's safety exceptions, without slot cycling.

-- The creator blocked the member at the removal, or the creator was suspended at it or within the window after
-- (known by p_at): outside the member's control.
create function sim.loyalty_creator_side_safety(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_removed_at timestamptz,
                                                p_reason text, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (p_reason = 'blocked'
          and (exists (select 1 from social.block_events e where e.blocker_id = p_creator and e.blocked_id = p_member and e.action = 'blocked'
                         and e.occurred_at between p_removed_at - interval '1 minute' and p_removed_at + interval '1 minute')
               or exists (select 1 from social.blocks b where b.blocker_id = p_creator and b.blocked_id = p_member
                            and b.blocked_at between p_removed_at - interval '1 minute' and p_removed_at + interval '1 minute')))
      or exists (select 1 from ops.enforcements e
                 where e.member_id = p_creator and e.level = 'suspension' and e.starts_at <= p_at
                   and e.starts_at <= p_removed_at + pg_catalog.make_interval(hours => p_cfg.safety_report_window_hours)
                   and (e.ends_at is null or e.ends_at > p_removed_at));
$$;
revoke all on function sim.loyalty_creator_side_safety(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz) from public, anon, authenticated;

-- The member blocked or reported the creator at the time of the removal (within the window either side, known by p_at).
create function sim.loyalty_member_safety_act(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_removed_at timestamptz,
                                              p_reason text, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (p_reason = 'blocked'
          and (exists (select 1 from social.block_events e where e.blocker_id = p_member and e.blocked_id = p_creator and e.action = 'blocked'
                         and e.occurred_at between p_removed_at - interval '1 minute' and p_removed_at + interval '1 minute')
               or exists (select 1 from social.blocks b where b.blocker_id = p_member and b.blocked_id = p_creator
                            and b.blocked_at between p_removed_at - interval '1 minute' and p_removed_at + interval '1 minute')))
      or exists (select 1 from ops.content_reports r
                 where r.reporter_id = p_member and r.target_owner_id = p_creator and r.created_at <= p_at
                   and r.created_at between p_removed_at - pg_catalog.make_interval(hours => p_cfg.safety_report_window_hours)
                                        and p_removed_at + pg_catalog.make_interval(hours => p_cfg.safety_report_window_hours));
$$;
revoke all on function sim.loyalty_member_safety_act(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz) from public, anon, authenticated;

-- Whether a Clique removal costs no slot (as seen at p_at).
create function sim.loyalty_safety_exempt(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_removed_at timestamptz,
                                          p_reason text, p_at timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_removed_at is null then
    return false;
  end if;
  if sim.loyalty_creator_side_safety(p_cfg, p_member, p_creator, p_removed_at, p_reason, p_at) then
    return true;
  end if;
  if not sim.loyalty_member_safety_act(p_cfg, p_member, p_creator, p_removed_at, p_reason, p_at) then
    return false;
  end if;
  -- Added back: the relationship resumed, so the removal was not a safety removal after all (it cools from its own time).
  if exists (select 1 from social.clique_members m
             where m.fan_id = p_member and m.creator_id = p_creator and m.added_at > p_removed_at and m.added_at <= p_at) then
    return false;
  end if;
  -- At most safety_exempt_max member-initiated safety removals in the window cost no slot.
  if (select count(*) from social.clique_members m
      where m.fan_id = p_member and m.removed_at <= p_at
        and m.removed_at >= p_removed_at - pg_catalog.make_interval(days => p_cfg.safety_exempt_window_days)
        and (m.removed_at < p_removed_at or (m.removed_at = p_removed_at and m.creator_id < p_creator))
        and not sim.loyalty_creator_side_safety(p_cfg, p_member, m.creator_id, m.removed_at, m.removal_reason, p_at)
        and sim.loyalty_member_safety_act(p_cfg, p_member, m.creator_id, m.removed_at, m.removal_reason, p_at)) >= p_cfg.safety_exempt_max then
    return false;
  end if;
  return true;
end;
$$;
revoke all on function sim.loyalty_safety_exempt(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz) from public, anon, authenticated;
comment on function sim.loyalty_safety_exempt(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz) is 'Whether a Clique removal costs no earning slot: the creator blocked the member or was suspended; or the member blocked or reported the creator at the removal (safety_report_window_hours), did not add them back, and has not used more than safety_exempt_max such removals in safety_exempt_window_days. Safety actions are never blocked; this only decides the cooldown.';

-- The member's earning slot for a creator at a time (20270110000000, with the safety exceptions above).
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
  v_exempt integer;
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
  with r as (
    select m.removed_at, sim.loyalty_safety_exempt(p_cfg, p_member, m.creator_id, m.removed_at, m.removal_reason, p_at) as exempt
    from social.clique_members m
    where p_cfg.replacement_cooldown_hours > 0 and m.fan_id = p_member
      and m.removed_at > p_at - v_cool and m.removed_at <= p_at)
  select coalesce(pg_catalog.array_agg(r.removed_at order by r.removed_at) filter (where not r.exempt), '{}'),
         (count(*) filter (where r.exempt))::integer
  into v_cooling, v_exempt
  from r;
  v_capacity := greatest(0, p_cfg.max_earning_creators - pg_catalog.cardinality(v_cooling));
  if v_rank <= v_capacity then
    return pg_catalog.jsonb_build_object('in_clique', true, 'earning', true, 'added_at', v_added, 'rank', v_rank,
                                         'slots', p_cfg.max_earning_creators, 'cooling', pg_catalog.cardinality(v_cooling),
                                         'safety_exempt', v_exempt);
  end if;
  if v_rank > p_cfg.max_earning_creators then
    return pg_catalog.jsonb_build_object('in_clique', true, 'earning', false, 'reason', 'beyond_clique_limit', 'added_at', v_added,
                                         'rank', v_rank, 'slots', p_cfg.max_earning_creators, 'cooling', pg_catalog.cardinality(v_cooling),
                                         'safety_exempt', v_exempt);
  end if;
  -- The slot this membership waits for frees when enough cooling removals have expired.
  v_next := v_cooling[v_rank - v_capacity] + v_cool;
  return pg_catalog.jsonb_build_object('in_clique', true, 'earning', false, 'reason', 'clique_slot_cooling', 'added_at', v_added,
                                       'rank', v_rank, 'slots', p_cfg.max_earning_creators, 'cooling', pg_catalog.cardinality(v_cooling),
                                       'safety_exempt', v_exempt, 'next_slot_at', v_next);
end;
$$;
comment on function sim.loyalty_slot(sim.loyalty_configs, uuid, uuid, timestamptz) is 'The member''s earning slot for a creator at a time: the earliest max_earning_creators Clique creators earn; each ordinary removal in the last replacement_cooldown_hours cools one slot (Next available Clique slot); a removal sim.loyalty_safety_exempt clears costs none (20270113000000).';

-- ---------------------------------------------------------------------------
-- 7. Consistency counts only earlier, sound qualified readings.

-- Whether a qualified reading may establish consistency: not when its award is held for review, was declined,
-- was refused for a confirmed integrity finding or was reversed by the founder.
create function sim.loyalty_qualification_counts(p_member uuid, p_post uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from sim.loyalty_awards a
    where a.member_id = p_member and (a.post_id = p_post or a.canonical_post_id = p_post)
      and (a.reason = 'integrity_confirmed'
           or (a.outcome = 'pending_review' and sim.loyalty_award_state(a.id) in ('pending_review', 'rejected'))
           or exists (select 1 from sim.loyalty_ledger l where l.award_id = a.id and l.status = 'reversal' and l.actor like 'founder:%')));
$$;
revoke all on function sim.loyalty_qualification_counts(uuid, uuid) from public, anon, authenticated;

-- Relationship progression (20270110000000), with one change: a period's consistency counts only qualified
-- readings that sim.loyalty_qualification_counts accepts, made strictly before p_as_of (p_include_at false: what
-- the award path decides the bonus on, so the reading being decided never establishes the credit that its own
-- weekly bonus pays for) or up to and including it (p_include_at true: the progress shown to the member after it).
create function sim.loyalty_progress_at(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_as_of timestamptz, p_include_at boolean)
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

  -- The creator's canonical live posts since the member added them, and whether the member enjoyed each in time,
  -- before p_as_of, with a sound qualified reading.
  with g as (
    select p.id, p.created_at, p.deleted_at, sim.loyalty_content_hash(p.id) as h
    from social.posts p where p.author_id = p_creator and p.created_at <= p_as_of
  ), c as (
    select g.*, pg_catalog.first_value(g.id) over (partition by g.h order by g.created_at, g.id) as canon from g
  )
  select coalesce(pg_catalog.array_agg(c.created_at order by c.created_at), '{}'),
         coalesce(pg_catalog.array_agg(exists (
           select 1 from sim.reading_qualifications q join c c2 on c2.id = q.post_id
           where q.member_id = p_member and c2.h = c.h and (q.qualified_at < p_as_of or (p_include_at and q.qualified_at = p_as_of))
             and q.qualified_at <= c.created_at + v_window
             and sim.loyalty_qualification_counts(p_member, q.post_id))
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
    'paused_periods', pg_catalog.cardinality(v_pauses),
    'readings', case when p_include_at then 'up_to_and_including' else 'strictly_before' end,
    'as_of', p_as_of);
end;
$$;
revoke all on function sim.loyalty_progress_at(sim.loyalty_configs, uuid, uuid, timestamptz, boolean) from public, anon, authenticated;

create or replace function sim.loyalty_progress(p_cfg sim.loyalty_configs, p_member uuid, p_creator uuid, p_as_of timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select sim.loyalty_progress_at(p_cfg, p_member, p_creator, p_as_of, false);
$$;
comment on function sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz) is 'Relationship progression with one creator against their own cadence (20270110000000). Since 20270113000000 a period counts only qualified readings made strictly before p_as_of that sim.loyalty_qualification_counts accepts: the reading being decided never establishes its own weekly bonus.';

-- ---------------------------------------------------------------------------
-- 8. Review holds resolve on their due date (nothing stays pending indefinitely).

create function sim.loyalty_expire_holds(p_member uuid)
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
comment on function sim.loyalty_expire_holds(uuid) is 'Server step (a member''s awards, or every member''s with null): a review hold past its due date that nobody decided is released when no finding was confirmed and declined when one was, as ledger rows with the engine as actor (the same source key as a founder decision, so it happens once). Runs on each award for the member and from the scheduled step (scripts/db/schedule-loyalty-holds.sql, not scheduled anywhere by this migration).';

-- ---------------------------------------------------------------------------
-- 9. The award path (20270110000000) with the effective emergency controls and the hold expiry.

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
                                  - case when v_bonus_slot then 1 else 0 end,
               -- What the bonus rests on: credited periods established by earlier qualified readings only.
               'basis', pg_catalog.jsonb_build_object('credits', v_basis -> 'credits', 'readings_before', v_q.qualified_at)) end,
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
comment on function sim.loyalty_award(uuid, uuid) is 'SP-MVP-EXT-001 C2: awards loyalty points for one server-confirmed qualified view (stream C) once per member and canonical post, under the configuration in force. Refuses (records nothing) while clique_loyalty is off, rewards are paused or terms are outstanding. Never reads intel, taxonomy or focus. Since 20270113000000: the weekly bonus rests only on consistency established by earlier qualified readings, the emergency controls apply until their review date, and the member''s overdue review holds are resolved first.';

-- ---------------------------------------------------------------------------
-- 10. The member summary and the founder overview, with the effective controls and the governance state.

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
  v_em sim.loyalty_emergency;
  v_now timestamptz := pg_catalog.now();
begin
  if not ops.feature_on('clique_loyalty') then
    return pg_catalog.jsonb_build_object('available', false);
  end if;
  v_cfg := sim.loyalty_config_current();
  v_em := sim.loyalty_emergency_effective();
  select * into v_pts from sim.loyalty_points(v_uid);
  return pg_catalog.jsonb_build_object(
    'available', true,
    'simulated', true,
    'redeemable', false,
    'rewards_paused', coalesce((select r.paused from sim.reward_settings r where r.id), false),
    -- Emergency controls, stated as they are now (a lapsed control is off): an earning pause is not a review and
    -- creates nothing pending; while one is on, the date it is reviewed by.
    'earning_status', case when v_em.earning_paused then 'earning_paused' when v_em.bonus_paused then 'bonus_paused' else 'earning' end,
    'earning_status_explanation_key', case when v_em.earning_paused then 'earning_paused'
                                           when v_em.bonus_paused then 'bonus_paused_still_earning_base' else 'earning' end,
    'earning_status_review_by', case when v_em.earning_paused or v_em.bonus_paused then v_em.review_by end,
    'config_version', v_cfg.version,
    'config_approved', v_cfg.approved,
    'points', pg_catalog.jsonb_build_object('available', v_pts.available, 'pending', v_pts.pending, 'base', v_pts.base, 'bonus', v_pts.bonus),
    'earning', pg_catalog.jsonb_build_object(
      'base_points', v_cfg.base_points, 'base_capped', v_cfg.base_cap_enabled, 'bonus_mechanism', v_cfg.bonus_mechanism,
      'intro_multiplier', v_cfg.intro_multiplier, 'boost_multiplier', v_cfg.boost_multiplier,
      'boost_allocation_posts', v_cfg.boost_allocation_posts, 'bonus_period_days', v_cfg.bonus_period_days,
      'periodic_bonus_intro', v_cfg.periodic_bonus_intro, 'periodic_bonus_boosted', v_cfg.periodic_bonus_boosted,
      'intro_credits', v_cfg.intro_credits, 'boost_credits', v_cfg.boost_credits,
      'new_content_window_hours', v_cfg.new_content_window_hours, 'max_earning_creators', v_cfg.max_earning_creators,
      'replacement_cooldown_hours', v_cfg.replacement_cooldown_hours,
      'ordinary_limits', v_cfg.ordinary_limits_enabled),
    'creators', coalesce((
      select pg_catalog.jsonb_agg(x.j order by x.added_at) from (
        select m.added_at, pg_catalog.jsonb_build_object(
          'creator', m.creator_id, 'username', v.username, 'display_name', v.display_name,
          'slot', sim.loyalty_slot(v_cfg, v_uid, m.creator_id, v_now),
          'progress', sim.loyalty_progress_at(v_cfg, v_uid, m.creator_id, v_now, true),
          'bonus_remaining', sim.loyalty_bonus_remaining(v_cfg, v_uid, m.creator_id, v_now)) as j
        from social.clique_members m join social.visible_members v on v.id = m.creator_id
        where m.fan_id = v_uid and m.removed_at is null) x), '[]'::jsonb));
end;
$$;
comment on function public.app_loyalty_summary() is 'SP-MVP-EXT-001 C2 (foundations, switch clique_loyalty, off): the member''s own loyalty account: available and pending points (base and bonus, simulated, not redeemable), how earning works under the configuration in force (approved or not), the earning status as it applies now (with its review date while paused), and for each Clique creator the earning slot, Boost status (Connected, Boost, Boost Plus: building, introductory, boosted) and progress, and bonus remaining. {available: false} while the switch is off.';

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
    'emergency_effective', pg_catalog.to_jsonb(sim.loyalty_emergency_effective()),
    'config_roles', coalesce((select pg_catalog.jsonb_object_agg(r.role, r.version) from sim.loyalty_config_roles r), '{}'::jsonb),
    'authority', pg_catalog.jsonb_build_object(
      'founder_actor', (select e.actor from sim.loyalty_authority_events e where e.kind = 'founder' order by e.id desc limit 1),
      'delegates', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('actor', g.actor, 'scope', g.scope, 'expires_at', g.expires_at,
                                                                                       'by', g.by_actor, 'reason', g.reason) order by g.id)
                             from sim.loyalty_authority_events g
                             where g.kind = 'grant' and g.expires_at > pg_catalog.now()
                               and not exists (select 1 from sim.loyalty_authority_events r where r.kind = 'revoke' and r.actor = g.actor and r.id > g.id)),
                            '[]'::jsonb)),
    'control_events', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('setting', c.setting, 'value', c.value, 'actor', c.actor,
                                                                                          'authority', c.authority, 'reason', c.reason, 'at', c.changed_at)
                                                            order by c.id desc)
                                from (select * from sim.loyalty_control_events order by id desc limit 20) c), '[]'::jsonb),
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
                         'integrity', a.integrity, 'review_due_at', a.review_due_at, 'overdue', a.review_due_at <= pg_catalog.now()) order by a.id)
                       from sim.loyalty_awards a where a.outcome = 'pending_review' and sim.loyalty_award_state(a.id) = 'pending_review'), '[]'::jsonb),
    'open_signals', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                         'signal', s.id, 'kind', s.kind, 'member', s.member_id, 'creator', s.creator_id, 'post', s.post_id, 'at', s.created_at)
                         order by s.id)
                       from sim.loyalty_review_signals s where not exists (select 1 from sim.loyalty_signal_resolutions r where r.signal_id = s.id)), '[]'::jsonb),
    'note', 'Simulated Connection Points: no monetary value, not redeemable. Values are illustrative until the founder approves a configuration.');
end;
$$;
comment on function public.app_founder_loyalty_overview(timestamptz, timestamptz) is 'Founder (SP-MVP-EXT-001 C2): the loyalty engine at a glance: switch, configuration in force (approved or not), the staging candidate and fallback, emergency controls (as set and as they apply now, with the review date), who may change them (founder actor, active delegates) and the latest control changes, awards by outcome and reason, base and bonus issued, issuance concentration, the review queue (with overdue holds) and open signals (default the last 30 days).';
