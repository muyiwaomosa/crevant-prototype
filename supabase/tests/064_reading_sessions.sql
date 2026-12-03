-- Staging-safe, read-only: SP-MVP-EXT-001 LR-03 foundations (20270106000000),
-- server-issued reading sessions and the video loyalty hook, built inactive
-- behind the reading_sessions switch. Catalog reads only (the switch's state
-- and whether the rule version in force is approved are reported, not
-- required). Skipped until applied.
--
-- Proves: the switch exists and members can't change it; app_features names
-- it; every member function refuses while it is off, is members only, runs
-- as its owner with an empty search path; the tables are function-only (row
-- security on, no grants), delete with the account and the post; one
-- qualification per member and post, never their own, append-only; the
-- thresholds are versioned and append-only; consumption_velocity is an
-- integrity flag kind; the server helpers are not callable by members.

\set ON_ERROR_STOP on
select to_regclass('sim.reading_sessions') is not null as reading_sessions_applied \gset
\if :reading_sessions_applied

do $$
declare
  bad text[] := '{}';
  f text;
  src text;
  t text;
begin
  if not exists (select 1 from ops.feature_switches where feature = 'reading_sessions') then
    bad := bad || 'the reading_sessions switch is missing'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE')
     or has_function_privilege('authenticated', 'ops.feature_on(text)', 'EXECUTE') then
    bad := bad || 'members can read or change switches directly'::text;
  end if;
  if position('''reading_sessions'', ops.feature_on(''reading_sessions'')' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0
     or position('''profile_reposts'', ops.feature_on(''profile_reposts'')' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0 then
    bad := bad || 'app_features: reading_sessions (or an earlier switch) missing'::text;
  end if;
  -- Integration: the last app_features definition names every SP-MVP-EXT-001 switch that exists.
  foreach t in array array['focus_areas', 'creator_profiles', 'content_classification', 'reading_sessions'] loop
    if exists (select 1 from ops.feature_switches where feature = t)
       and position(pg_catalog.format('%L, ops.feature_on(%L)', t, t) in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0 then
      bad := bad || ('app_features does not name the ' || t || ' switch');
    end if;
  end loop;

  -- Member functions: members only, owner-run, empty search path, refused while off.
  foreach f in array array['public.app_reading_session_start(uuid, uuid)', 'public.app_reading_session_report(uuid, uuid, jsonb)',
                           'public.app_reading_session_end(uuid, uuid, jsonb)', 'public.app_founder_reading_telemetry(timestamptz, timestamptz)'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
      continue;
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or not (select prosecdef from pg_proc where oid = f::regprocedure)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))) then
      bad := bad || (f || ': not members-only, owner-run with an empty search path');
    end if;
    src := (select prosrc from pg_proc where oid = f::regprocedure);
    if f like 'public.app_founder_%' then
      if position('social.current_founder()' in src) = 0 then
        bad := bad || (f || ': not founder only');
      end if;
    elsif position('social.current_member()' in src) = 0
          or src !~ 'if not ops\.feature_on\(''reading_sessions''\) then\s+raise exception ''not_available''' then
      bad := bad || (f || ': does not check the member and refuse while reading_sessions is off');
    end if;
  end loop;

  -- Server helpers: never callable by members or visitors.
  foreach f in array array['sim.reading_rules_current()', 'sim.reading_required_ms(sim.reading_rules, text, text)',
                           'sim.video_loyalty_required_ms(sim.reading_rules, integer)',
                           'sim.reading_record_qualification(uuid, uuid, uuid, text, text, uuid, sim.reading_rules, integer, bigint)',
                           'sim.reading_session_json(sim.reading_sessions, boolean)',
                           'sim.reading_session_apply(uuid, uuid, uuid, jsonb, boolean)', 'sim.video_loyalty_hook()'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
    elsif has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || (f || ' is callable by members or visitors');
    end if;
  end loop;

  -- Tables: function-only access.
  foreach t in array array['sim.reading_rules', 'sim.reading_settings', 'sim.reading_sessions', 'sim.reading_reports',
                           'sim.reading_qualifications', 'sim.reading_rejections'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || (t || ': row security off or granted to members or visitors');
    end if;
  end loop;

  -- Deletion: the member's rows go with their account and with the post (qualifications also
  -- with the author's account: member, author, post).
  if (select count(*) from pg_constraint c
      where c.contype = 'f' and c.confdeltype = 'c'
        and ((c.conrelid = 'sim.reading_sessions'::regclass and c.confrelid in ('auth.users'::regclass, 'social.posts'::regclass))
          or (c.conrelid = 'sim.reading_qualifications'::regclass and c.confrelid in ('auth.users'::regclass, 'social.posts'::regclass))
          or (c.conrelid = 'sim.reading_rejections'::regclass and c.confrelid = 'auth.users'::regclass)
          or (c.conrelid = 'sim.reading_reports'::regclass and c.confrelid = 'sim.reading_sessions'::regclass))) <> 7 then
    bad := bad || 'reading rows do not all delete with the account, the post or the session'::text;
  end if;

  -- One qualification per member and post, never their own, append-only.
  if (select pg_get_constraintdef(c.oid) from pg_constraint c
      where c.conrelid = 'sim.reading_qualifications'::regclass and c.contype = 'p') <> 'PRIMARY KEY (member_id, post_id)'
     or not exists (select 1 from pg_constraint c where c.conrelid = 'sim.reading_qualifications'::regclass
                    and c.conname = 'reading_qualifications_not_own' and pg_get_constraintdef(c.oid) = 'CHECK ((member_id <> author_id))')
     or not exists (select 1 from pg_trigger g where g.tgrelid = 'sim.reading_qualifications'::regclass
                    and g.tgname = 'reading_qualifications_append_only' and not g.tgisinternal)
     or not exists (select 1 from pg_trigger g where g.tgrelid = 'sim.reading_rules'::regclass
                    and g.tgname = 'reading_rules_append_only' and not g.tgisinternal) then
    bad := bad || 'qualifications are not once per member and post, never own, append-only (or the rules are not append-only)'::text;
  end if;
  -- A replayed report: one row per session and request id.
  if (select pg_get_constraintdef(c.oid) from pg_constraint c
      where c.conrelid = 'sim.reading_reports'::regclass and c.contype = 'p') <> 'PRIMARY KEY (session_id, request_id)'
     or not exists (select 1 from pg_constraint c where c.conrelid = 'sim.reading_sessions'::regclass and c.contype = 'u'
                    and pg_get_constraintdef(c.oid) = 'UNIQUE (member_id, client_request_id)') then
    bad := bad || 'request ids are not unique per session (reports) or per member (starts)'::text;
  end if;
  if not exists (select 1 from sim.reading_settings s join sim.reading_rules r on r.version = s.rule_version where s.id) then
    bad := bad || 'no reading rule version is in force'::text;
  end if;
  if position('''consumption_velocity''' in (select pg_get_constraintdef(c.oid) from pg_constraint c
                                             where c.conrelid = 'sim.integrity_flags'::regclass and c.conname = 'integrity_flags_kind_check')) = 0 then
    bad := bad || 'consumption_velocity is not an integrity flag kind'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: reading sessions: %', bad;
  end if;
  raise notice 'PASS: reading sessions (LR-03 foundations): the reading_sessions switch (now %), members-only functions refused while off, function-only tables deleted with the account and post, one qualification per member and post never their own, replay-safe request ids, versioned thresholds (rule % in force, approved: %)',
    case when (select enabled from ops.feature_switches where feature = 'reading_sessions') then 'on' else 'off' end,
    (select s.rule_version from sim.reading_settings s where s.id),
    (select r.approved from sim.reading_settings s join sim.reading_rules r on r.version = s.rule_version where s.id);
end $$;

\else
\echo 'Skipped 064_reading_sessions.sql: 20270106000000 is not applied here.'
\endif
