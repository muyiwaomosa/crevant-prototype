-- Staging-safe, read-only: SP-MVP-EXT-001 round 3 stream L (20270113000000),
-- loyalty structure and integrity governance on the C2 engine. Catalog and
-- configuration reads only (the version in force, the switch and any
-- delegation are reported, not required). Skipped until applied.
--
-- Proves: loyalty-eb2 is the staging candidate and loyalty-v0 the fallback,
-- neither approved, and the designations are append-only; the founder's
-- actor is recorded and delegations carry a scope and an expiry of at most
-- 90 days; the authority and the review date are enforced by triggers on
-- every control event and every change of the version in force or the
-- emergency controls (no direct update); the emergency review limit and the
-- safety exception limits are configuration; the integrity rule that
-- reciprocity, pair concentration and volume never hold alone is a
-- constraint; the new tables are function-only and the controls are not
-- callable by members or visitors.

\set ON_ERROR_STOP on
select to_regclass('sim.loyalty_authority_events') is not null as loyalty_structure_applied \gset
\if :loyalty_structure_applied

do $$
declare
  bad text[] := '{}';
  f text;
  t text;
begin
  -- The designations: the candidate and the fallback, never approved by this migration.
  if (select version from sim.loyalty_config_roles where role = 'staging_candidate') is distinct from 'loyalty-eb2'
     or (select version from sim.loyalty_config_roles where role = 'fallback') is distinct from 'loyalty-v0' then
    bad := bad || 'loyalty-eb2 is not the staging candidate or loyalty-v0 is not the fallback'::text;
  end if;
  if exists (select 1 from sim.loyalty_configs c join sim.loyalty_config_roles r using (version) where c.approved and r.designated_by = 'migration') then
    bad := bad || 'a designated configuration claims approval'::text;
  end if;
  if (select replacement_cooldown_hours from sim.loyalty_configs where version = 'loyalty-eb2') is distinct from 336 then
    bad := bad || 'the EB2 replacement cooldown is not the 14 days of the founder direction'::text;
  end if;

  -- The founder's actor and the shape of delegations.
  if not exists (select 1 from sim.loyalty_authority_events where kind = 'founder') then
    bad := bad || 'no founder actor is recorded'::text;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'loyalty_authority_grant' and conrelid = 'sim.loyalty_authority_events'::regclass)
     or exists (select 1 from sim.loyalty_authority_events where kind = 'grant' and (expires_at is null or expires_at > created_at + interval '90 days')) then
    bad := bad || 'a delegation may have no expiry or one past 90 days'::text;
  end if;

  -- The triggers that enforce authority, the review date and recording.
  foreach t in array array['sim.loyalty_control_events:loyalty_control_events_authority', 'sim.loyalty_control_events:loyalty_control_events_candidate',
                           'sim.loyalty_settings:loyalty_settings_guard', 'sim.loyalty_emergency:loyalty_emergency_guard',
                           'sim.loyalty_config_roles:loyalty_config_roles_append_only',
                           'sim.loyalty_authority_events:loyalty_authority_events_append_only'] loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = split_part(t, ':', 1)::regclass and g.tgname = split_part(t, ':', 2) and g.tgenabled = 'O') then
      bad := bad || (t || ' is missing or disabled');
    end if;
  end loop;

  -- Configuration, not code: the review limit and the safety exception limits.
  if (select max_days from sim.loyalty_emergency) is null
     or exists (select 1 from sim.loyalty_configs where safety_report_window_hours is null or safety_exempt_max is null or safety_exempt_window_days is null) then
    bad := bad || 'the emergency review limit or the safety exception limits are not configuration'::text;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'loyalty_configs_never_alone' and conrelid = 'sim.loyalty_configs'::regclass and convalidated) then
    bad := bad || 'the constraint that reciprocity, concentration and volume never hold alone is missing'::text;
  end if;
  if exists (select 1 from sim.loyalty_configs
             where integrity_strong_kinds && array['reciprocal_engagement', 'pair_concentration', 'consumption_velocity']
                or integrity_signal_families ? 'consumption_velocity') then
    bad := bad || 'a configuration makes reciprocity, concentration or volume a strong or corroborating signal'::text;
  end if;
  if exists (select 1 from sim.loyalty_control_events where id > 0 and txid is null) then
    bad := bad || 'a control event has no transaction'::text;
  end if;

  -- Function-only tables and controls nobody else can call.
  foreach t in array array['sim.loyalty_config_roles', 'sim.loyalty_authority_events'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('anon', t, 'select') or has_table_privilege('authenticated', t, 'select')
       or has_table_privilege('authenticated', t, 'insert') then
      bad := bad || (t || ' is not function-only');
    end if;
  end loop;
  foreach f in array array['ops.set_loyalty_delegate(text,text,text,integer,text)', 'ops.set_loyalty_delegate_revoked(text,text,text)',
                           'ops.set_loyalty_emergency_until(text,text,boolean,boolean,integer,integer,timestamptz)',
                           'ops.set_loyalty_candidate_in_force(text,text,text)', 'ops.set_loyalty_fallback_in_force(text,text)',
                           'sim.loyalty_actor_authority(text,text)', 'sim.loyalty_emergency_effective()', 'sim.loyalty_expire_holds(uuid)',
                           'sim.loyalty_qualification_counts(uuid,uuid)', 'sim.loyalty_progress_at(sim.loyalty_configs, uuid, uuid, timestamptz, boolean)'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
    elsif has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') then
      bad := bad || (f || ' is callable by members or visitors');
    elsif (select not prosecdef or coalesce(array_to_string(proconfig, ','), '') !~ 'search_path=""' from pg_proc where oid = to_regprocedure(f)) then
      bad := bad || (f || ' is not owner-run with an empty search path');
    end if;
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: loyalty structure: %', bad;
  end if;
  raise notice 'PASS: loyalty structure (20270113000000): loyalty-eb2 is the staging candidate and loyalty-v0 the fallback (append-only designations, not approved; in force now: %; clique_loyalty on: %); the founder actor and % active delegation(s) are recorded, each with a scope and an expiry of at most 90 days; triggers enforce authority, the review date and recording on every control change; the emergency review limit (% days) and the safety exception limits are configuration; reciprocity, concentration and volume can never hold alone; the tables are function-only and the controls owner-run and not callable by members',
    (select config_version from sim.loyalty_settings), (select enabled from ops.feature_switches where feature = 'clique_loyalty'),
    (select count(*) from sim.loyalty_authority_events g where g.kind = 'grant' and g.expires_at > now()
       and not exists (select 1 from sim.loyalty_authority_events r where r.kind = 'revoke' and r.actor = g.actor and r.id > g.id)),
    (select max_days from sim.loyalty_emergency);
end $$;

\else
\echo 'Skipped 075_loyalty_structure.sql: 20270113000000 is not applied here.'
\endif
