-- Staging-safe, read-only: SP-ACT-001 Release 1, registration journey (20270119000000).
--   * app_registration_link_status (visitors too): one coarse word from
--     ops.registration_check, no counts, no other read;
--   * app_record_funnel_event (visitors too): only through
--     ops.registration_funnel_record, which stores nothing while the
--     registration_funnel switch is off, keeps an allow-listed step and reason
--     with a random session id and nothing personal, within limits;
--   * the funnel tables: private (no member or visitor access, row level
--     security on), no personal column; the daily table holds counts only;
--     the retention function and the founder report are server only, the
--     founder read goes through social.current_founder();
--   * app_finish_joining and app_joining_status: signed-in accounts only,
--     membership only through public.app_claim_access; acceptances recorded
--     as 'joining', and the acceptance source check allows exactly the three.
-- Catalog reads and one switch read only. Skipped until 20270119000000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_finish_joining(text, boolean, text, text, jsonb)') is not null as registration_journey_applied \gset
\if :registration_journey_applied

do $$
declare
  bad text[] := '{}';
  fn text;
  src text;
begin
  -- 1. Every new public function runs as its owner with an empty search path.
  foreach fn in array array['public.app_registration_link_status(text)', 'public.app_record_funnel_event(text, text, text)',
                            'public.app_founder_registration_funnel(integer)', 'public.app_joining_status()',
                            'public.app_finish_joining(text, boolean, text, text, jsonb)'] loop
    if not (select p.prosecdef and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=""%'
            from pg_proc p where p.oid = fn::regprocedure) then
      bad := bad || (fn || ' does not run as its owner with an empty search path');
    end if;
    if not has_function_privilege('authenticated', fn, 'execute') then
      bad := bad || (fn || ' is not callable by signed-in accounts');
    end if;
  end loop;
  -- Visitors: exactly the link status and the funnel step.
  foreach fn in array array['public.app_registration_link_status(text)', 'public.app_record_funnel_event(text, text, text)'] loop
    if not has_function_privilege('anon', fn, 'execute') then bad := bad || (fn || ' is not callable by visitors'); end if;
  end loop;
  foreach fn in array array['public.app_founder_registration_funnel(integer)', 'public.app_joining_status()',
                            'public.app_finish_joining(text, boolean, text, text, jsonb)'] loop
    if has_function_privilege('anon', fn, 'execute') then bad := bad || (fn || ' is callable by visitors'); end if;
  end loop;

  -- 2. The link status: the registration check's status, mapped to five words, nothing else read.
  src := (select prosrc from pg_proc where oid = 'public.app_registration_link_status(text)'::regprocedure);
  if position('ops.registration_check(v_code)' in src) = 0 or src ~* '\mcount\(|\mfrom\M'
     or src !~ '''ok''' or src !~ '''full''' or src !~ '''paused''' or src !~ '''referrer_limit''' or src !~ '''invalid''' then
    bad := bad || 'the link status answers more than the coarse status'::text;
  end if;

  -- 3. Funnel recording: the switch, the allow-list and the limits.
  src := (select prosrc from pg_proc where oid = 'ops.registration_funnel_record(text, text, text)'::regprocedure);
  if position('ops.feature_on(''registration_funnel'')' in src) = 0 or position('>= 40' in src) = 0 or position('>= 5000' in src) = 0
     or position('invalid_request' in src) = 0 then
    bad := bad || 'funnel recording without its switch, allow-list or limits'::text;
  end if;
  if position('ops.registration_funnel_record(p_session, p_event, p_reason)' in (select prosrc from pg_proc where oid = 'public.app_record_funnel_event(text, text, text)'::regprocedure)) = 0 then
    bad := bad || 'app_record_funnel_event does not go through ops.registration_funnel_record'::text;
  end if;
  if not exists (select 1 from ops.feature_switches where feature = 'registration_funnel') then
    bad := bad || 'the registration_funnel switch is missing'::text;
  end if;
  foreach fn in array array['ops.registration_funnel_record(text, text, text)', 'ops.registration_funnel_report(integer)',
                            'analytics.registration_funnel_retention()'] loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute') then
      bad := bad || (fn || ' is callable by members or visitors');
    end if;
  end loop;
  if position('social.current_founder()' in (select prosrc from pg_proc where oid = 'public.app_founder_registration_funnel(integer)'::regprocedure)) = 0 then
    bad := bad || 'the funnel counts are not founder only'::text;
  end if;
  if position('interval ''1 hour''' in (select prosrc from pg_proc where oid = 'ops.registration_funnel_record(text, text, text)'::regprocedure)) = 0
     or position('- 90' in (select prosrc from pg_proc where oid = 'analytics.registration_funnel_retention()'::regprocedure)) = 0 then
    bad := bad || 'the hourly limit or the 90 day retention is missing'::text;
  end if;

  -- 4. The funnel tables: private, row level security on, nothing personal.
  foreach fn in array array['analytics.registration_funnel_events', 'analytics.registration_funnel_daily'] loop
    if not (select relrowsecurity from pg_class where oid = fn::regclass) then bad := bad || (fn || ' without row level security'); end if;
    if has_table_privilege('anon', fn, 'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated', fn, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || (fn || ' reachable by members or visitors');
    end if;
  end loop;
  if exists (select 1 from information_schema.columns
             where table_schema = 'analytics' and table_name in ('registration_funnel_events', 'registration_funnel_daily')
               and column_name ~* '(user|member|account|email|ip|agent|device|address|code|referr|actor)') then
    bad := bad || 'a funnel table stores something personal'::text;
  end if;
  if (select array_agg(column_name::text order by column_name) from information_schema.columns
      where table_schema = 'analytics' and table_name = 'registration_funnel_events')
     is distinct from array['event', 'id', 'occurred_at', 'reason', 'session_id'] then
    bad := bad || 'the funnel events have other columns than the session, step, reason and time'::text;
  end if;

  -- 5. Finishing joining: the caller's own account, membership only through the claim.
  src := (select prosrc from pg_proc where oid = 'public.app_finish_joining(text, boolean, text, text, jsonb)'::regprocedure);
  if position('auth.uid()' in src) = 0 or position('public.app_claim_access(p_code' in src) = 0
     or position('versions_changed' in src) = 0 or position('''joining''' in src) = 0 or position('SPJ01' in src) = 0 then
    bad := bad || 'finishing joining does not claim through app_claim_access, check the versions or undo a refused claim'::text;
  end if;
  if (select prosrc from pg_proc where oid = 'public.app_joining_status()'::regprocedure) ~* '\m(insert|update|delete)\M' then
    bad := bad || 'the joining status writes'::text;
  end if;
  if pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.policy_acceptances'::regclass and conname = 'policy_acceptances_source_check'))
     !~ 'registration.*in_app.*joining' then
    bad := bad || 'the acceptance source is not registration, in_app or joining'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: registration journey: %', bad;
  end if;
  raise notice 'PASS: registration journey: the coarse link status and the funnel step for visitors (recording %), private funnel tables without personal data, founder-only counts, and finishing joining only through the claim',
    case when ops.feature_on('registration_funnel') then 'ON' else 'off' end;
end $$;

\else
\echo 'Skipped 087_registration_journey.sql: 20270119000000 is not applied here.'
\endif
