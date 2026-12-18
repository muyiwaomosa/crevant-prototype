-- TEST ONLY (throwaway databases). SP-PRODUCT-005A (20270129100000): the pilot waitlist application as the real
-- login roles (submit_v3 validation by role, the unchanged abuse controls, duplicates, consent), the recruitment
-- counts, the answers carried by id, and the founder's review in the member project (deferral, overview aggregates).
-- Everything happens in one transaction that is rolled back.
\set ON_ERROR_STOP on

begin;

update ops.settings set enabled = true where key = 'waitlist_submissions';
update ops.settings set value = 'notice-2026-12' where key = 'waitlist_notice_version';
delete from ops.waitlist_rate_limits;

-- submit_v3 with one change from a complete, valid supporter application.
create function pg_temp.app(over jsonb default '{}') returns text language plpgsql as $$
declare
  a jsonb := jsonb_build_object(
    'email', 'sp5-' || md5(over::text) || '@example.test', 'country', 'CA', 'participation', 'supporting',
    'content_interests', '["music","books"]'::jsonb, 'motivation', 'I want to support the creators I listen to every day.',
    'feedback_willing', 'yes', 'platform', null, 'audience_size', null, 'publishing_frequency', null, 'creator_profile_url', null,
    'heard_via', null, 'source', 'newsletter', 'age', true, 'consent', true, 'notice', 'notice-2026-12', 'ref', null) || over;
begin
  return waitlist_api.submit_v3(
    a ->> 'email', a ->> 'country', a ->> 'participation',
    case when jsonb_typeof(a -> 'content_interests') = 'array' then array(select jsonb_array_elements_text(a -> 'content_interests')) end,
    a ->> 'motivation', a ->> 'feedback_willing', a ->> 'platform', a ->> 'audience_size', a ->> 'publishing_frequency',
    a ->> 'creator_profile_url', a ->> 'heard_via', a ->> 'source', (a ->> 'age')::boolean, (a ->> 'consent')::boolean, a ->> 'notice',
    encode(sha256(convert_to('email:' || (a ->> 'email'), 'UTF8')), 'hex'), encode(sha256(convert_to('client:' || (a ->> 'email'), 'UTF8')), 'hex'),
    a ->> 'ref');
end; $$;
grant execute on function pg_temp.app(jsonb) to waitlist_writer;

do $$
declare
  got text;
  c record;
  j jsonb;
  n integer;
  creator constant jsonb := '{"participation":"creating","platform":"youtube","audience_size":"10k_50k","publishing_frequency":"weekly"}';
begin
  set local role waitlist_writer;

  -- 1. Valid applications by role.
  got := pg_temp.app('{"email":"supporter@example.test"}');
  if got <> 'ok' then raise exception 'FAIL: a valid supporter application was refused (%)', got; end if;
  got := pg_temp.app(creator || '{"email":"creator@example.test","creator_profile_url":"https://www.youtube.com/@maya","heard_via":"creator","country":"gb"}');
  if got <> 'ok' then raise exception 'FAIL: a valid creator application was refused (%)', got; end if;
  got := pg_temp.app('{"email":"both@example.test","participation":"both","platform":"tiktok","audience_size":"under_1k","publishing_frequency":"daily","content_interests":["food","food","travel"]}');
  if got <> 'ok' then raise exception 'FAIL: a valid creating-and-supporting application was refused (%)', got; end if;
  -- Exploring: the creator questions are shown but optional.
  got := pg_temp.app('{"email":"explorer@example.test","participation":"exploring"}');
  if got <> 'ok' then raise exception 'FAIL: an exploring application without creator answers was refused (%)', got; end if;
  got := pg_temp.app('{"email":"explorer2@example.test","participation":"exploring","platform":"instagram","publishing_frequency":"occasionally"}');
  if got <> 'ok' then raise exception 'FAIL: an exploring application with some creator answers was refused (%)', got; end if;

  -- 2. Required answers and fixed lists: each one wrong is 'invalid', and nothing is counted or stored.
  for c in select * from (values
      ('no country', '{"country":null}'),
      ('a country inferred or made up', '{"country":"XX"}'),
      ('a three letter country', '{"country":"CAN"}'),
      ('no participation', '{"participation":null}'),
      ('a role instead of an answer', '{"participation":"creator"}'),
      ('no interests', '{"content_interests":[]}'),
      ('a missing interests list', '{"content_interests":null}'),
      ('an unknown interest', '{"content_interests":["music","crypto"]}'),
      ('faith, which the waitlist does not ask', '{"content_interests":["faith"]}'),
      ('no motivation', '{"motivation":"   "}'),
      ('a motivation over 280 characters', jsonb_build_object('motivation', repeat('a', 281))),
      ('markup in the motivation', '{"motivation":"<script>alert(1)</script>"}'),
      ('no feedback answer', '{"feedback_willing":null}'),
      ('an unknown feedback answer', '{"feedback_willing":"always"}'),
      ('an unknown way of hearing', '{"heard_via":"billboard"}'),
      ('creator answers from a supporter', '{"platform":"youtube"}'),
      ('a profile link from a supporter', '{"creator_profile_url":"https://example.com/me"}'),
      ('a creator without a platform', creator || '{"platform":null}'),
      ('a creator without an audience band', creator || '{"audience_size":null}'),
      ('a creator without a frequency', creator || '{"publishing_frequency":null}'),
      ('both without creator answers', '{"participation":"both"}'),
      ('an old audience band', creator || '{"audience_size":"1k_10k"}'),
      ('an unknown audience band', creator || '{"audience_size":"1m_plus"}'),
      ('an unknown frequency', creator || '{"publishing_frequency":"hourly"}'),
      ('an unknown platform', creator || '{"platform":"myspace"}'),
      ('an http profile link', creator || '{"creator_profile_url":"http://example.com/me"}'),
      ('a javascript link', creator || '{"creator_profile_url":"javascript:alert(1)"}'),
      ('a link with credentials', creator || '{"creator_profile_url":"https://me:pw@example.com/"}'),
      ('a link to a bare host', creator || '{"creator_profile_url":"https://localhost/"}'),
      ('a link over 200 characters', creator || jsonb_build_object('creator_profile_url', 'https://example.com/' || repeat('a', 190))),
      ('no 18+ confirmation', '{"age":false}'),
      ('no consent', '{"consent":false}'),
      ('a bad email', '{"email":"not-an-email"}')) as t (what, over) loop
    got := pg_temp.app(c.over::jsonb);
    if got <> 'invalid' then raise exception 'FAIL: % was answered % (expected invalid)', c.what, got; end if;
  end loop;
  got := pg_temp.app('{"email":"old-notice@example.test","notice":"notice-2026-11"}');
  if got <> 'notice_changed' then raise exception 'FAIL: an old notice version was answered % (expected notice_changed)', got; end if;
  reset role;
  if (select count(*) from ops.waitlist where email like '%@example.test') <> 5 then
    raise exception 'FAIL: a refused application was stored (% entries)', (select count(*) from ops.waitlist where email like '%@example.test');
  end if;
  if (select coalesce(sum(hits), 0) from ops.waitlist_rate_limits where bucket = 'global') <> 5 then
    raise exception 'FAIL: refused applications were counted against the rate limits';
  end if;

  -- 3. What was stored: normalised answers, the consent with the notice version, intent filled from participation,
  --    creator answers only for creators, no inferred anything.
  if (select row(country, participation, content_interests, motivation, feedback_willing, platform, audience_size, intent, interests, shares_content)::text
      from ops.waitlist where email = 'supporter@example.test')
     <> row('CA', 'supporting', '{books,music}'::text[], 'I want to support the creators I listen to every day.', 'yes', null::text, null::text, 'discover', '{}'::text[], null::text)::text then
    raise exception 'FAIL: the supporter application was not stored as given';
  end if;
  if (select row(country, platform, audience_size, publishing_frequency, creator_profile_url, heard_via, intent)::text from ops.waitlist where email = 'creator@example.test')
     <> row('GB', 'youtube', '10k_50k', 'weekly', 'https://www.youtube.com/@maya', 'creator', 'create')::text then
    raise exception 'FAIL: the creator application was not stored as given';
  end if;
  if (select content_interests from ops.waitlist where email = 'both@example.test') <> '{food,travel}' then
    raise exception 'FAIL: repeated interests were kept';
  end if;
  if (select intent from ops.waitlist where email = 'explorer@example.test') is not null then
    raise exception 'FAIL: exploring was recorded as an intent';
  end if;
  if exists (select 1 from ops.waitlist w where w.email like '%@example.test' and w.email_verified_at is not null) then
    raise exception 'FAIL: an application was stored as verified';
  end if;
  if (select count(*) from ops.waitlist_consents wc join ops.waitlist w on w.id = wc.waitlist_id
      where w.email like '%@example.test' and wc.kind = 'waitlist' and wc.granted and wc.notice_version = 'notice-2026-12') <> 5 then
    raise exception 'FAIL: the consent was not recorded with the notice version';
  end if;
  if not exists (select 1 from ops.acquisition_events where event = 'waitlist_signup' and self_reported_referral and source = 'newsletter') then
    raise exception 'FAIL: hearing about Splitpost from a creator was not counted as a self-reported referral';
  end if;
  -- Whitespace in the motivation is folded to single spaces.
  set local role waitlist_writer;
  got := pg_temp.app(jsonb_build_object('email', 'folded@example.test', 'motivation', '  Two' || chr(10) || chr(10) || 'lines   here  '));
  reset role;
  if got <> 'ok' or (select motivation from ops.waitlist where email = 'folded@example.test') <> 'Two lines here' then
    raise exception 'FAIL: the motivation was not folded to plain text (%)', got;
  end if;

  -- 4. A repeat application for an address already on the list changes nothing and answers the same ok.
  set local role waitlist_writer;
  got := pg_temp.app('{"email":"Supporter@Example.test","country":"US","participation":"both","platform":"x","audience_size":"500k_plus","publishing_frequency":"daily"}');
  reset role;
  if got <> 'ok' then raise exception 'FAIL: a repeat application was not answered ok (%)', got; end if;
  if (select row(country, participation)::text from ops.waitlist where email = 'supporter@example.test') <> row('CA', 'supporting')::text then
    raise exception 'FAIL: a repeat application changed the stored answers';
  end if;

  -- 5. The abuse controls are the same: 3 a day per email, 10 an hour per client, 60 a minute overall.
  delete from ops.waitlist_rate_limits;
  set local role waitlist_writer;
  for n in 1..3 loop
    got := pg_temp.app('{"email":"limit@example.test"}');
    if got <> 'ok' then raise exception 'FAIL: submission % for one address was refused (%)', n, got; end if;
  end loop;
  got := pg_temp.app('{"email":"limit@example.test"}');
  if got <> 'rate_limited' then raise exception 'FAIL: a fourth submission for one address in a day was answered %', got; end if;
  reset role;
  delete from ops.waitlist_rate_limits;
  insert into ops.waitlist_rate_limits (bucket, window_start, hits)
  values ('global', to_timestamp(floor(extract(epoch from now()) / 60) * 60), 60);
  set local role waitlist_writer;
  got := pg_temp.app('{"email":"flood@example.test"}');
  if got <> 'rate_limited' then raise exception 'FAIL: the 61st submission in a minute was answered %', got; end if;
  reset role;
  delete from ops.waitlist_rate_limits;
  set local role waitlist_writer;
  -- Without the salted keys nothing is stored.
  if waitlist_api.submit_v3('nokey@example.test', 'CA', 'supporting', '{music}', 'Hello there', 'yes', null, null, null, null, null, null,
                            true, true, 'notice-2026-12', 'nothex', 'nothex', null) <> 'invalid' then
    raise exception 'FAIL: a submission without salted keys was accepted';
  end if;
  reset role;

  -- 6. Closed means closed: the switch, or no approved notice.
  update ops.settings set enabled = false where key = 'waitlist_submissions';
  set local role waitlist_writer;
  if pg_temp.app('{"email":"closed@example.test"}') <> 'closed' then raise exception 'FAIL: the application was accepted while closed'; end if;
  reset role;
  update ops.settings set enabled = true where key = 'waitlist_submissions';
  update ops.settings set value = null where key = 'waitlist_notice_version';
  set local role waitlist_writer;
  if pg_temp.app('{"email":"closed@example.test"}') <> 'closed' then raise exception 'FAIL: the application was accepted without an approved notice'; end if;
  reset role;
  if exists (select 1 from ops.waitlist where email = 'closed@example.test') then raise exception 'FAIL: a closed submission was stored'; end if;

  -- 7. The table refuses incomplete or out-of-role answers whoever writes them.
  begin
    insert into ops.waitlist (email, age_confirmed, waitlist_consent_version, waitlist_consented_at, participation)
    values ('incomplete@example.test', true, 'notice-2026-12', now(), 'supporting');
    raise exception 'FAIL: an incomplete application was stored';
  exception when check_violation then null;
  end;
  begin
    insert into ops.waitlist (email, age_confirmed, waitlist_consent_version, waitlist_consented_at, participation, country, content_interests,
                              motivation, feedback_willing, audience_size)
    values ('outofrole@example.test', true, 'notice-2026-12', now(), 'supporting', 'CA', '{music}', 'Hi', 'no', 'under_1k');
    raise exception 'FAIL: creator answers were stored for a supporter';
  exception when check_violation then null;
  end;
  -- Legacy entries (no application) stay valid.
  insert into ops.waitlist (email, age_confirmed, waitlist_consent_version, waitlist_consented_at, shares_content, platform, audience_band)
  values ('legacy@example.test', true, 'notice-2026-11', now(), 'yes', 'youtube', '1k_10k');
end $$;

-- 8. Recruitment counts and the answers by id, as the handoff and admin logins.
update ops.waitlist set email_verified_at = now() where email in ('supporter@example.test', 'creator@example.test', 'both@example.test', 'legacy@example.test');

do $$
declare
  s jsonb;
  d jsonb;
  ids uuid[];
  v_creator uuid := (select id from ops.waitlist where email = 'creator@example.test');
  v_supporter uuid := (select id from ops.waitlist where email = 'supporter@example.test');
  v_explorer uuid := (select id from ops.waitlist where email = 'explorer@example.test');
begin
  set local role waitlist_admin;
  s := waitlist_api.admin_recruitment_summary();
  reset role;
  if (s ->> 'verified')::int < 4 or (s ->> 'pending_verification')::int < 4
     or (s -> 'participation' ->> 'creating')::int < 1 or (s -> 'participation' ->> 'legacy')::int < 1
     or (s -> 'country' ->> 'GB')::int < 1 or (s -> 'audience_size' ->> '10k_50k')::int < 1
     or (s -> 'content_interests' ->> 'music')::int < 1 or (s -> 'heard_via' ->> 'creator')::int < 1 then
    raise exception 'FAIL: the recruitment counts are wrong: %', s;
  end if;
  -- Distributions count verified entries only: the unverified explorer is in the totals, not in a distribution.
  if s -> 'participation' ? 'exploring' then raise exception 'FAIL: an unverified entry shaped a distribution'; end if;
  if s::text ~ '@|sp5-|support the creators|youtube\.com' then raise exception 'FAIL: the recruitment counts carry an address, link or free text'; end if;
  set local role waitlist_handoff;
  if waitlist_api.handoff_recruitment_summary() <> s then raise exception 'FAIL: the handoff counts differ from the admin counts'; end if;
  -- Answers leave only for entries already handed off and still eligible, by id, without the address.
  d := waitlist_api.handoff_application_details(array[v_creator, v_supporter, v_explorer]);
  if jsonb_array_length(d) <> 0 then raise exception 'FAIL: answers left for entries never handed off: %', d; end if;
  reset role;
  update ops.waitlist set handoff_exported_at = now() where id in (v_creator, v_explorer);
  set local role waitlist_handoff;
  d := waitlist_api.handoff_application_details(array[v_creator, v_supporter, v_explorer]);
  reset role;
  if jsonb_array_length(d) <> 1 or (d -> 0 ->> 'waitlist_id')::uuid <> v_creator then
    raise exception 'FAIL: answers left for an unverified or never handed off entry: %', d;
  end if;
  if (select array_agg(k order by k) from jsonb_object_keys(d -> 0) k)
     <> array['audience_size', 'content_interests', 'country', 'creator_profile_url', 'feedback_willing', 'heard_via', 'motivation',
              'participation', 'publishing_frequency', 'waitlist_id'] then
    raise exception 'FAIL: the answers carry more than the application: %', d;
  end if;
  -- A decided entry no longer sends its answers.
  update ops.waitlist set handoff_outcome = 'declined', handoff_outcome_at = now(), status = 'not_selected' where id = v_creator;
  set local role waitlist_handoff;
  if jsonb_array_length(waitlist_api.handoff_application_details(array[v_creator])) <> 0 then raise exception 'FAIL: a declined entry still sent its answers'; end if;
  begin
    perform waitlist_api.handoff_application_details(array(select gen_random_uuid() from generate_series(1, 501)));
    raise exception 'FAIL: more than 500 ids were accepted';
  exception when raise_exception then
    if sqlerrm <> 'too_many' then raise; end if;
  end;
  reset role;
end $$;

-- 9. Member side: the founder's review, where the review copies exist (staging and member Production).
select to_regclass('ops.waitlist_review') is not null as has_review \gset
\if :has_review
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000f5f01', 'sp5-f@example.test', now(), '{}'),
  ('00000000-0000-4000-8000-0000000f5f02', 'sp5-m@example.test', now(), '{}');
reset role;
update public.profiles p set username = 'sp5_' || right(p.id::text, 1), display_name = 'Sp5 ' || right(p.id::text, 1)
where p.id in ('00000000-0000-4000-8000-0000000f5f01', '00000000-0000-4000-8000-0000000f5f02');
update ops.member_launch_settings set founder_user_id = '00000000-0000-4000-8000-0000000f5f01', external_access_approved = true where id;
update ops.registration_settings set paused = false where id;
select ops.grant_member_access('00000000-0000-4000-8000-0000000f5f01', 'founder', 'sp5-test');
select ops.grant_member_access('00000000-0000-4000-8000-0000000f5f02', 'fan', 'sp5-test');

create function pg_temp.row(n text, email text) returns jsonb language sql as $$
  select jsonb_build_object('waitlist_id', ('00000000-0000-4000-8000-0000000f5a0' || n)::uuid, 'email', email,
    'joined_at', now() - interval '5 days', 'verified_at', now() - interval '4 days', 'consent_version', 'notice-2026-12',
    'consented_at', now() - interval '5 days', 'groups', '[]'::jsonb, 'intent', null, 'platform', null,
    'audience_band', null, 'introduced_by_creator', null, 'source', 'site', 'creator_ref', null) $$;
create function pg_temp.w(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000000f5a0' || n)::uuid $$;
create function pg_temp.as_member(n text) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000f5f0' || n || '","role":"authenticated"}', true) $$;
grant execute on function pg_temp.row(text, text) to service_role;
grant execute on function pg_temp.w(text) to service_role, authenticated;
grant execute on function pg_temp.as_member(text) to authenticated;

do $$
declare
  j jsonb;
  n integer;
  got text;
begin
  set local role service_role;
  j := public.svc_waitlist_import(jsonb_build_array(pg_temp.row('1', 'sp5a1@example.test'), pg_temp.row('2', 'sp5a2@example.test'),
                                                     pg_temp.row('3', 'sp5a3@example.test')));
  if (j ->> 'imported')::int <> 3 then raise exception 'FAIL: the import was wrong: %', j; end if;
  -- The copies whose answers are still to be read.
  j := public.svc_waitlist_details_needed();
  if j <> jsonb_build_array(pg_temp.w('1'), pg_temp.w('2'), pg_temp.w('3')) and (select count(*) from jsonb_array_elements_text(j)) <> 3 then
    raise exception 'FAIL: the copies needing answers were wrong: %', j;
  end if;
  -- Answers for 1 and 2; 2 has a link that fails the check (skipped, the copy keeps no answers); 3 was asked about
  -- but the waitlist returned nothing (marked read); an id not asked about is never written.
  n := public.svc_waitlist_application_details(array[pg_temp.w('1'), pg_temp.w('2'), pg_temp.w('3')], jsonb_build_array(
    jsonb_build_object('waitlist_id', pg_temp.w('1'), 'country', 'CA', 'participation', 'creating', 'content_interests', '["music"]'::jsonb,
                       'motivation', 'Making music with my fans.', 'feedback_willing', 'yes', 'audience_size', '5k_10k',
                       'publishing_frequency', 'weekly', 'creator_profile_url', 'https://example.com/me', 'heard_via', null),
    jsonb_build_object('waitlist_id', pg_temp.w('2'), 'country', 'CA', 'participation', 'creating', 'content_interests', '["music"]'::jsonb,
                       'motivation', 'Hi', 'feedback_willing', 'yes', 'audience_size', '100k_500k', 'publishing_frequency', 'daily',
                       'creator_profile_url', 'javascript:alert(1)', 'heard_via', null),
    jsonb_build_object('waitlist_id', pg_temp.w('4'), 'country', 'CA', 'participation', 'supporting', 'content_interests', '["music"]'::jsonb,
                       'motivation', 'Hi', 'feedback_willing', 'yes')));
  if n <> 1 then raise exception 'FAIL: % answers were stored (expected 1)', n; end if;
  if jsonb_array_length(public.svc_waitlist_details_needed()) <> 0 then raise exception 'FAIL: copies asked about were not marked read'; end if;
  -- Waitlist-wide counts: an object of counts only.
  if not public.svc_waitlist_recruitment_summary('{"total": 9, "verified": 4, "participation": {"creating": 2}}') then
    raise exception 'FAIL: the recruitment counts were not stored';
  end if;
  begin
    perform public.svc_waitlist_recruitment_summary('{"email": "x@example.test"}');
    raise exception 'FAIL: counts holding an address were stored';
  exception when raise_exception then
    if sqlerrm <> 'invalid_summary' then raise; end if;
  end;
  reset role;

  -- Members and visitors can't run the bridge's new steps.
  perform pg_temp.as_member('2');
  set local role authenticated;
  begin
    perform public.svc_waitlist_details_needed();
    raise exception 'FAIL: a member read which copies need answers';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.app_founder_waitlist_decide(array[pg_temp.w('1')], 'deferred', null);
    raise exception 'FAIL: a member deferred an applicant';
  exception when raise_exception then
    if sqlerrm !~ 'not_founder' then raise; end if;
  end;
  reset role;

  -- The founder: approve (shortlist), defer, decline; the overview carries the answers and the aggregates.
  perform pg_temp.as_member('1');
  set local role authenticated;
  if public.app_founder_waitlist_decide(array[pg_temp.w('1')], 'approved', 'creator') <> 1 then raise exception 'FAIL: approval did not apply'; end if;
  if public.app_founder_waitlist_decide(array[pg_temp.w('2')], 'deferred', null) <> 1 then raise exception 'FAIL: deferral did not apply'; end if;
  begin
    perform public.app_founder_waitlist_decide(array[pg_temp.w('3')], 'rejected', null);
    raise exception 'FAIL: an unknown decision was accepted';
  exception when raise_exception then
    if sqlerrm <> 'invalid_decision' then raise; end if;
  end;
  j := public.app_founder_waitlist_overview();
  reset role;
  if (select a ->> 'decision' from jsonb_array_elements(j -> 'applicants') a where (a ->> 'waitlist_id')::uuid = pg_temp.w('2')) <> 'deferred' then
    raise exception 'FAIL: the deferral is not shown';
  end if;
  if (select row(a ->> 'country', a ->> 'participation', a ->> 'audience_size', a ->> 'creator_profile_url', a ->> 'motivation')::text
      from jsonb_array_elements(j -> 'applicants') a where (a ->> 'waitlist_id')::uuid = pg_temp.w('1'))
     <> row('CA', 'creating', '5k_10k', 'https://example.com/me', 'Making music with my fans.')::text then
    raise exception 'FAIL: the answers are not in the overview: %', j -> 'applicants';
  end if;
  if (select a ->> 'creator_profile_url' from jsonb_array_elements(j -> 'applicants') a where (a ->> 'waitlist_id')::uuid = pg_temp.w('2')) is not null then
    raise exception 'FAIL: a link that failed its check was stored';
  end if;
  if j -> 'recruitment' -> 'review' -> 'decision' <> '{"approved": 1, "deferred": 1, "pending": 1}'::jsonb
     or j -> 'recruitment' -> 'review' -> 'shortlisted_creators' <> '{"emerging": 1, "established": 0, "unknown": 0}'::jsonb
     or j -> 'recruitment' -> 'review' -> 'shortlisted_by_cohort' <> '{"creator": 1}'::jsonb
     or (j -> 'recruitment' -> 'waitlist' ->> 'total')::int <> 9 or j -> 'recruitment' ->> 'waitlist_at' is null
     or j -> 'recruitment' -> 'cohorts' is null then
    raise exception 'FAIL: the recruitment aggregates are wrong: %', j -> 'recruitment';
  end if;
  -- Every key 20261224000000 returned is still there.
  if not (j ?& array['applicants', 'invitations', 'recent', 'may_send', 'last_import_at', 'pending_deletions', 'pending_outcomes']) then
    raise exception 'FAIL: the overview lost a key';
  end if;
  -- A deferred copy is never invited and never declined on the waitlist; it expires like any copy.
  set local role service_role;
  j := public.svc_waitlist_bridge_pending();
  reset role;
  if j -> 'declined' @> jsonb_build_array(pg_temp.w('2')) or j -> 'approved' @> jsonb_build_array(pg_temp.w('2')) then
    raise exception 'FAIL: a deferred applicant was carried as declined or approved';
  end if;
  begin
    set local role service_role;
    perform public.svc_invitation_create(pg_temp.w('2'));
    raise exception 'FAIL: a deferred applicant was invited';
  exception when raise_exception then
    if sqlerrm <> 'not_approved' then raise; end if;
  end;
  reset role;
end $$;
\else
\echo 'Member side of 996_sp005_waitlist_application.sql skipped: no review copies here.'
\endif

do $$ begin raise notice 'PASS: SP-PRODUCT-005A waitlist application: required by role, fixed lists, plain text and https links only; the same abuse controls and duplicate rule; counts only; answers by id for handed-off, eligible entries; the founder defers, shortlists and declines'; end $$;

rollback;
