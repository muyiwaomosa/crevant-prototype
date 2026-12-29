-- Pilot membership guarantees (20261122000000_member_access).
--
-- STAGING-SAFE: read-only. Every check inspects only the catalogs (tables,
-- privileges, triggers, function definitions), never membership rows, so the
-- staging deploy workflow can run it against staging after an apply.
-- Behaviour tests that grant, revoke and expire access live in
-- supabase/tests-local/070_member_access.sql and never run against staging.

-- 1. The membership tables: private, row level security on, no policies, and
--    no member or visitor privileges of any kind.
do $$
declare
  t text;
  r text;
begin
  foreach t in array array['ops.member_access', 'ops.member_access_events'] loop
    if to_regclass(t) is null then
      raise exception 'FAIL: % is missing', t;
    end if;
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      raise exception 'FAIL: row level security is off on %', t;
    end if;
    if exists (select 1 from pg_policies where schemaname || '.' || tablename = t) then
      raise exception 'FAIL: % has row level security policies (members must never read it)', t;
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
        raise exception 'FAIL: role % has privileges on %', r, t;
      end if;
    end loop;
  end loop;
  if to_regclass('social.visible_members') is null
     or has_table_privilege('authenticated', 'social.visible_members', 'SELECT')
     or has_table_privilege('anon', 'social.visible_members', 'SELECT') then
    raise exception 'FAIL: social.visible_members is missing or readable by members';
  end if;
  raise notice 'PASS: membership tables are private, with row level security and no member access';
end $$;

-- 2. Only server code can grant or revoke; the helpers aren't callable by members.
do $$
declare
  f text;
begin
  foreach f in array array[
    'ops.grant_member_access(uuid,text,text,timestamp with time zone,text)',
    'ops.revoke_member_access(uuid,text,text)',
    'ops.member_access_active(uuid)',
    'ops.member_access_record()',
    'ops.member_access_events_append_only()',
    'social.current_access()'
  ] loop
    if to_regprocedure(f) is null then
      raise exception 'FAIL: % is missing', f;
    end if;
    if has_function_privilege('anon', to_regprocedure(f), 'EXECUTE') or has_function_privilege('authenticated', to_regprocedure(f), 'EXECUTE') then
      raise exception 'FAIL: members or visitors can call %', f;
    end if;
  end loop;
  foreach f in array array['ops.grant_member_access(uuid,text,text,timestamp with time zone,text)', 'ops.revoke_member_access(uuid,text,text)'] loop
    if not (select prosecdef from pg_proc where oid = to_regprocedure(f))
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = to_regprocedure(f)), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = to_regprocedure(f)), '{}'))) then
      raise exception 'FAIL: % must run as its owner with an empty search path', f;
    end if;
  end loop;
  raise notice 'PASS: only server code can grant or revoke pilot membership';
end $$;

-- 3. Every change is recorded, with the database login and role that made
--    it, and the record can't be edited or erased.
do $$
begin
  if (select count(*) from information_schema.columns
      where table_schema = 'ops' and table_name = 'member_access_events'
        and column_name in ('db_session_user', 'db_role') and is_nullable = 'NO') <> 2 then
    raise exception 'FAIL: the membership history does not record the database login and role';
  end if;
  if position('session_user' in (select prosrc from pg_proc where oid = 'ops.member_access_record()'::regprocedure)) = 0 then
    raise exception 'FAIL: the membership history trigger does not record session_user';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'ops.member_access'::regclass and tgname = 'member_access_record' and tgenabled <> 'D') then
    raise exception 'FAIL: changes to ops.member_access are not recorded';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'ops.member_access_events'::regclass and tgname = 'member_access_events_no_update' and tgenabled <> 'D')
     or not exists (select 1 from pg_trigger where tgrelid = 'ops.member_access_events'::regclass and tgname = 'member_access_events_no_truncate' and tgenabled <> 'D') then
    raise exception 'FAIL: the membership history is not append-only';
  end if;
  raise notice 'PASS: every membership change is recorded, in an append-only history';
end $$;

-- 4. The gate itself: every member function checks pilot membership.
--    app_access_state reports only the caller's own state; app_me and
--    app_set_profile need membership (the profile may be incomplete); every
--    other function needs membership and a complete profile.
do $$
declare
  r record;
  bad text[] := '{}';
begin
  for r in
    select p.proname, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'app\_%'
  loop
    if r.proname = 'app_access_state' then
      if position('ops.member_access a on a.user_id = v_uid' in r.prosrc) = 0 then bad := bad || r.proname; end if;
    elsif r.proname in ('app_me', 'app_set_profile') then
      if position('social.current_access()' in r.prosrc) = 0 then bad := bad || r.proname; end if;
    elsif r.proname = 'app_attest_adult' then
      -- Foundation v2 (20261130000000): the caller's own confirmation, active membership required.
      if position('auth.uid()' in r.prosrc) = 0 or position('ops.member_access_active(v_uid)' in r.prosrc) = 0 then bad := bad || r.proname; end if;
    elsif r.proname = 'app_claim_access' then
      -- Foundation v2: membership is obtained here, only through the registration check and the launch gate.
      if position('auth.uid()' in r.prosrc) = 0 or position('ops.registration_check(v_code)' in r.prosrc) = 0
         or position('email_confirmed_at is null' in r.prosrc) = 0 or position('p_adult_attested is not true' in r.prosrc) = 0 then bad := bad || r.proname; end if;
    elsif r.proname = 'app_finish_joining' then
      -- SP-ACT-001 R1.6 (20270119000000): membership only through the claim itself (its checks, lock and launch gate).
      if position('auth.uid()' in r.prosrc) = 0 or position('public.app_claim_access(p_code' in r.prosrc) = 0
         or position('email_confirmed_at' in r.prosrc) = 0 or position('p_adult_attested is not true' in r.prosrc) = 0 then bad := bad || r.proname; end if;
    elsif r.proname = 'app_joining_status' then
      -- R1.6: the caller's own state only; grants nothing.
      if position('auth.uid()' in r.prosrc) = 0 or position('t.user_id = v_uid' in r.prosrc) = 0 or position('a.user_id = v_uid' in r.prosrc) = 0
         or r.prosrc ~* '\m(insert|update|delete)\M' then bad := bad || r.proname; end if;
    elsif r.proname = 'app_push_device_remove' then
      -- Phone notifications (20270131990000): turning them off works for any signed-in account, its own browser only.
      if position('v_uid uuid := auth.uid()' in r.prosrc) = 0 or position('where d.member_id = v_uid and (p_endpoint is null or d.endpoint = p_endpoint)' in r.prosrc) = 0
         or r.prosrc ~* '\m(insert|update)\M' then bad := bad || r.proname; end if;
    elsif r.proname = 'app_registration_link_status' then
      -- R1.7: visitors, one coarse word from the registration check; no counts, reads nothing else.
      if position('ops.registration_check(v_code)' in r.prosrc) = 0 or r.prosrc ~* '\mcount\(|\mfrom\M' then bad := bad || r.proname; end if;
    elsif r.proname = 'app_record_funnel_event' then
      -- R1.8: visitors and members, one allow-listed step through ops.registration_funnel_record (switch, limits).
      if position('ops.registration_funnel_record(p_session, p_event, p_reason)' in r.prosrc) = 0
         or position('ops.feature_on(''registration_funnel'')' in coalesce((select prosrc from pg_proc where oid = to_regprocedure('ops.registration_funnel_record(text, text, text)')), '')) = 0 then
        bad := bad || r.proname;
      end if;
    elsif r.proname = 'app_required_policies' then
      -- R1.9 (20270120000000): visitors and members, exactly the required document versions (ops.required_policies()), nothing else.
      if btrim(regexp_replace(r.prosrc, '\s+', ' ', 'g')) <> 'select ops.required_policies();' then bad := bad || r.proname; end if;
    elsif r.proname like 'app\_mod\_%' then
      -- Moderation (20261124000000): membership AND moderator, through social.current_moderator().
      if position('social.current_moderator()' in r.prosrc) = 0 then bad := bad || r.proname; end if;
    elsif r.proname = 'app_public_post' then
      -- Public previews (20261204000000): no membership (visitors), but only eligible posts, only while on, rate limited.
      if position('ops.public_preview_settings' in r.prosrc) = 0 or position('social.visible_members' in r.prosrc) = 0 or position('s.deleted_at is null' in r.prosrc) = 0 or (position('social.preview_consents' in r.prosrc) = 0 and position('social.preview_optouts' in r.prosrc) = 0) or position('ops.content_reports' in r.prosrc) = 0 or position('rate_limited' in r.prosrc) = 0 then bad := bad || r.proname; end if;
    elsif r.proname like 'app\_founder\_%' then
      -- Feedback (20261126000000): membership AND the founder cohort, through social.current_founder().
      if position('social.current_founder()' in r.prosrc) = 0 then bad := bad || r.proname; end if;
    elsif r.proname in ('app_my_policy_status', 'app_accept_current_policies', 'app_submit_member_request', 'app_my_member_requests',
                        'app_withdraw_member_request', 'app_my_deletion_consequences')
          and to_regprocedure('social.current_member_policy_exempt()') is not null then
      -- Acceptance enforcement (20261231300000): accepting the documents and privacy requests need
      -- membership but not the acceptance itself, through social.current_member_policy_exempt().
      if position('social.current_member_policy_exempt()' in r.prosrc) = 0 then bad := bad || r.proname; end if;
    elsif r.proname in ('app_my_milestones', 'app_mark_milestone') then
      -- SP-UX-001 baseline (20261231400000): the welcome shows before setup, so membership (profile may
      -- be incomplete) through social.current_access(), and the document acceptance check of current_member.
      if position('social.current_access()' in r.prosrc) = 0 or position('ops.policies_outstanding(v_uid)' in r.prosrc) = 0 then bad := bad || r.proname; end if;
    elsif position('social.current_member()' in r.prosrc) = 0 then
      bad := bad || r.proname;
    end if;
  end loop;
  -- From 20261231300000 the identity checks are in social.current_member_policy_exempt(), which current_member calls.
  if position('social.current_access()' in (select prosrc from pg_proc where oid = coalesce(to_regprocedure('social.current_member_policy_exempt()'), 'social.current_member()'::regprocedure))) = 0
     or (to_regprocedure('social.current_member_policy_exempt()') is not null
         and position('social.current_member_policy_exempt()' in (select prosrc from pg_proc where oid = 'social.current_member()'::regprocedure)) = 0) then
    bad := bad || 'social.current_member'::text;
  end if;
  if position('ops.member_access_active(v_uid)' in (select prosrc from pg_proc where oid = 'social.current_access()'::regprocedure)) = 0 then
    bad := bad || 'social.current_access'::text;
  end if;
  -- Foundation v2: access also requires the adult confirmation.
  if to_regclass('ops.age_attestations') is not null
     and position('ops.adult_attested(v_uid)' in (select prosrc from pg_proc where oid = 'social.current_access()'::regprocedure)) = 0 then
    bad := bad || 'social.current_access (adult confirmation)'::text;
  end if;
  if to_regprocedure('social.current_moderator()') is not null
     and (position('social.current_member()' in (select prosrc from pg_proc where oid = to_regprocedure('social.current_moderator()'))) = 0
          or position('ops.moderator_active(v_uid)' in (select prosrc from pg_proc where oid = to_regprocedure('social.current_moderator()'))) = 0) then
    bad := bad || 'social.current_moderator'::text;
  end if;
  if to_regprocedure('social.current_founder()') is not null
     and (position('social.current_member()' in (select prosrc from pg_proc where oid = to_regprocedure('social.current_founder()'))) = 0
          or position('a.cohort = ''founder''' in (select prosrc from pg_proc where oid = to_regprocedure('social.current_founder()'))) = 0) then
    bad := bad || 'social.current_founder'::text;
  end if;
  if position('social.visible_members' in (select prosrc from pg_proc where oid = 'social.is_member(uuid)'::regprocedure)) = 0 then
    bad := bad || 'social.is_member'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: these do not enforce pilot membership: %', bad;
  end if;
  raise notice 'PASS: every member function enforces pilot membership in the database';
end $$;
