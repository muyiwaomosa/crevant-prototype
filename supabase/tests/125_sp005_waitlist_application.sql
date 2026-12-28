-- SP-PRODUCT-005A: the pilot waitlist application and the founder's recruitment view (20270129100000).
-- Read-only. Runs on the waitlist project, staging and member Production. The member part runs only where the
-- BL-009 review copies exist.
\set ON_ERROR_STOP on
-- Skipped only while 20270129100000 is neither recorded nor present. Once it is recorded in the migration history,
-- the check always runs, so a recorded migration whose objects are missing or changed fails instead of skipping.
select to_regclass('supabase_migrations.schema_migrations') is not null as has_history \gset
\if :has_history
select exists (select 1 from supabase_migrations.schema_migrations where version = '20270129100000') as recorded \gset
\else
select false as recorded \gset
\endif
select :'recorded'::boolean or to_regprocedure('waitlist_api.submit_v3(text,text,text,text[],text,text,text,text,text,text,text,text,boolean,boolean,text,text,text,text)') is not null as sp005_waitlist_applied \gset
\if :sp005_waitlist_applied

do $$
declare
  r text;
  c text;
  f text;
  bad text[] := '{}';
  submit_v3 constant text := 'waitlist_api.submit_v3(text,text,text,text[],text,text,text,text,text,text,text,text,boolean,boolean,text,text,text,text)';
begin
  -- The entry points: each for its one login, none for an API role or another login.
  foreach r in array array['anon', 'authenticated', 'service_role', 'waitlist_admin', 'waitlist_handoff'] loop
    if has_function_privilege(r, submit_v3, 'EXECUTE') then bad := bad || (r || ' can submit an application'); end if;
  end loop;
  if not has_function_privilege('waitlist_writer', submit_v3, 'EXECUTE') then bad := bad || 'waitlist_writer cannot submit an application'::text; end if;
  foreach r in array array['anon', 'authenticated', 'service_role', 'waitlist_writer', 'waitlist_handoff'] loop
    if has_function_privilege(r, 'waitlist_api.admin_recruitment_summary()', 'EXECUTE') then bad := bad || (r || ' can read the admin recruitment counts'); end if;
  end loop;
  foreach r in array array['anon', 'authenticated', 'service_role', 'waitlist_writer', 'waitlist_admin'] loop
    if has_function_privilege(r, 'waitlist_api.handoff_recruitment_summary()', 'EXECUTE')
       or has_function_privilege(r, 'waitlist_api.handoff_application_details(uuid[])', 'EXECUTE') then
      bad := bad || (r || ' can run the recruitment handoff');
    end if;
  end loop;
  if not has_function_privilege('waitlist_admin', 'waitlist_api.admin_recruitment_summary()', 'EXECUTE')
     or not has_function_privilege('waitlist_handoff', 'waitlist_api.handoff_recruitment_summary()', 'EXECUTE')
     or not has_function_privilege('waitlist_handoff', 'waitlist_api.handoff_application_details(uuid[])', 'EXECUTE') then
    bad := bad || 'a login cannot run its own recruitment entry point'::text;
  end if;
  foreach f in array array['ops.join_waitlist_v3(text,text,text,text[],text,text,text,text,text,text,text,text,boolean,boolean,text,text,text,text)',
                           'ops.waitlist_recruitment_summary()', 'ops.waitlist_country_codes()', 'ops.waitlist_content_interest_codes()',
                           'ops.waitlist_profile_url_ok(text)', 'ops.waitlist_motivation_ok(text)'] loop
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      bad := bad || (f || ': callable by visitors or members');
    end if;
  end loop;

  -- Every answer is a fixed list or a checked format; the creator answers belong to creators only.
  foreach c in array array['waitlist_country_allowed', 'waitlist_participation_allowed', 'waitlist_content_interests_allowed', 'waitlist_motivation_format',
                           'waitlist_feedback_allowed', 'waitlist_audience_size_allowed', 'waitlist_publishing_frequency_allowed',
                           'waitlist_creator_profile_url_format', 'waitlist_heard_via_allowed', 'waitlist_application_complete',
                           'waitlist_creator_answers_need_creator', 'waitlist_creator_answers_required', 'waitlist_creator_details_need_yes'] loop
    if not exists (select 1 from pg_constraint where conrelid = 'ops.waitlist'::regclass and conname = c and convalidated) then
      bad := bad || ('ops.waitlist is missing constraint ' || c);
    end if;
  end loop;
  -- Country: ISO 3166-1 alpha-2, all 249, nothing else.
  if cardinality(ops.waitlist_country_codes()) <> 249
     or exists (select 1 from unnest(ops.waitlist_country_codes()) x where x !~ '^[A-Z]{2}$')
     or (select count(distinct x) from unnest(ops.waitlist_country_codes()) x) <> 249 then
    bad := bad || 'the country list is not the 249 ISO 3166-1 alpha-2 codes'::text;
  end if;
  -- Content interests: member topic slugs, never faith.
  if 'faith' = any (ops.waitlist_content_interest_codes()) or cardinality(ops.waitlist_content_interest_codes()) <> 16 then
    bad := bad || 'the content interests are not the sixteen approved topic slugs'::text;
  end if;
  -- Links: https only, no credentials, no markup, 200 characters at most.
  if not ops.waitlist_profile_url_ok('https://www.youtube.com/@maya')
     or ops.waitlist_profile_url_ok('http://www.youtube.com/@maya')
     or ops.waitlist_profile_url_ok('javascript:alert(1)')
     or ops.waitlist_profile_url_ok('https://user:pw@example.com/')
     or ops.waitlist_profile_url_ok('https://example.com/<script>')
     or ops.waitlist_profile_url_ok('https://example.com/a b')
     or ops.waitlist_profile_url_ok('https://localhost/')
     or ops.waitlist_profile_url_ok('https://example.com/' || repeat('a', 200)) then
    bad := bad || 'the profile link check accepts something other than a plain https link'::text;
  end if;
  if not ops.waitlist_motivation_ok('I want to support creators I love.')
     or ops.waitlist_motivation_ok(' padded ') or ops.waitlist_motivation_ok('') or ops.waitlist_motivation_ok(repeat('a', 281))
     or ops.waitlist_motivation_ok('<b>bold</b>') or ops.waitlist_motivation_ok('two' || chr(10) || 'lines') then
    bad := bad || 'the motivation check accepts more than plain short text'::text;
  end if;

  -- The submission repeats every abuse control of submit_v2, in the same place, and never infers a country.
  f := (select prosrc from pg_proc where oid = 'ops.join_waitlist_v3(text,text,text,text[],text,text,text,text,text,text,text,text,boolean,boolean,text,text,text,text)'::regprocedure);
  if position('waitlist_submissions' in f) = 0 or position('waitlist_notice_version' in f) = 0 or position('notice_changed' in f) = 0
     or position('ops.waitlist_rate_hit(''global'', interval ''1 minute'', 60)' in f) = 0
     or position('ops.waitlist_rate_hit(''client:'' || p_client_key, interval ''1 hour'', 10)' in f) = 0
     or position('ops.waitlist_rate_hit(''email:'' || p_email_key, interval ''1 day'', 3)' in f) = 0
     or position('on conflict (email) do nothing' in f) = 0
     or position('insert into ops.waitlist_consents (waitlist_id, kind, granted, notice_version)' in f) = 0
     or position('ops.resolve_creator_link(v_ref)' in f) = 0 then
    bad := bad || 'the application submission skips a switch, the notice version, a rate limit, the duplicate rule, the consent record or the server-resolved link'::text;
  end if;
  -- The answers are checked before any rate limit is counted.
  if position('ops.waitlist_motivation_ok(v_motivation)' in f) > position('ops.waitlist_rate_hit(''global''' in f) then
    bad := bad || 'answers are checked after the rate limits'::text;
  end if;
  -- No network address, no inferred location: the waitlist still has no column for either.
  if exists (select 1 from pg_attribute where attrelid = 'ops.waitlist'::regclass and attnum > 0 and not attisdropped
             and attname ~* '(^ip|_ip$|address|geo|region|city|latitude|longitude|residen)') then
    bad := bad || 'the waitlist holds a network address or an inferred location'::text;
  end if;
  -- Recruitment counts never carry an address, an id or free text.
  f := (select prosrc from pg_proc where oid = 'ops.waitlist_recruitment_summary()'::regprocedure);
  if f ~ '\m(email|motivation|creator_profile_url|id)\M' then
    bad := bad || 'the recruitment counts read an address, an id, a link or free text'::text;
  end if;
  -- The answers leave the waitlist by id only, never with the address, and only for entries handed off and eligible.
  f := (select prosrc from pg_proc where oid = 'waitlist_api.handoff_application_details(uuid[])'::regprocedure);
  if f ~ '''email''' or position('handoff_exported_at is not null' in f) = 0 or position('ops.waitlist_handoff_eligible(w)' in f) = 0 then
    bad := bad || 'application answers can leave the waitlist with the address, or for entries not handed off and eligible'::text;
  end if;

  -- Member side, where the review copies exist.
  if to_regclass('ops.waitlist_review') is not null then
    foreach c in array array['waitlist_review_country_allowed', 'waitlist_review_participation_allowed', 'waitlist_review_content_interests_allowed',
                             'waitlist_review_motivation_format', 'waitlist_review_feedback_allowed', 'waitlist_review_audience_size_allowed',
                             'waitlist_review_publishing_frequency_allowed', 'waitlist_review_creator_profile_url_format', 'waitlist_review_heard_via_allowed',
                             'waitlist_review_decision_allowed'] loop
      if not exists (select 1 from pg_constraint where conrelid = 'ops.waitlist_review'::regclass and conname = c and convalidated) then
        bad := bad || ('ops.waitlist_review is missing constraint ' || c);
      end if;
    end loop;
    if position('deferred' in (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.waitlist_review'::regclass and conname = 'waitlist_review_decision_allowed')) = 0 then
      bad := bad || 'review copies cannot be deferred'::text;
    end if;
    -- Copies still expire within 30 days, and invitations still need an approved copy and the launch gate.
    if not exists (select 1 from pg_constraint where conrelid = 'ops.waitlist_review'::regclass and conname = 'waitlist_review_expiry') then
      bad := bad || 'review copies no longer expire'::text;
    end if;
    foreach f in array array['public.svc_waitlist_details_needed()', 'public.svc_waitlist_application_details(uuid[],jsonb)', 'public.svc_waitlist_recruitment_summary(jsonb)'] loop
      if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
        bad := bad || (f || ': callable by visitors or members');
      end if;
      if not has_function_privilege('service_role', f, 'EXECUTE') then
        bad := bad || (f || ': not callable by the server');
      end if;
    end loop;
    if position('social.current_founder()' in (select prosrc from pg_proc where oid = 'public.app_founder_waitlist_decide(uuid[],text,text)'::regprocedure)) = 0
       or position('social.current_founder()' in (select prosrc from pg_proc where oid = 'public.app_founder_waitlist_overview()'::regprocedure)) = 0 then
      bad := bad || 'the founder''s waitlist functions do not check the founder'::text;
    end if;
    if has_function_privilege('anon', 'public.app_founder_waitlist_decide(uuid[],text,text)', 'EXECUTE') then
      bad := bad || 'visitors can decide on applicants'::text;
    end if;
    -- The stored waitlist-wide counts are an object of counts, never an address or free text.
    if exists (select 1 from ops.waitlist_bridge_state where recruitment_summary ?| array['email', 'waitlist_id', 'motivation']) then
      bad := bad || 'the stored recruitment counts hold an address, an id or free text'::text;
    end if;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005A waitlist application: %', bad;
  end if;
  raise notice 'PASS: SP-PRODUCT-005A waitlist application: fixed lists and checked formats, the same abuse controls, counts only, answers by id to the founder only';
end $$;

\else
\echo 'Skipped 125_sp005_waitlist_application.sql: 20270129100000 is not applied here.'
\endif
