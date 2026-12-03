-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 integration (20270106500000):
-- the classifier snapshot (stream A's side of stream B's contract), the
-- observed creator profile (CR-07) and the founder's controlled backfill,
-- behind the existing content_classification and creator_profiles switches.
-- One transaction, rolled back.
--
--   F = ...0b530001 founder   C = 0002 creator   O = 0003 another member
\set ON_ERROR_STOP on
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b53' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon, service_role;
create function pg_temp.call_as(m text, sql text) returns jsonb language plpgsql as $$
declare
  r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    execute sql into r;
  exception when others then
    r := pg_catalog.to_jsonb('ERROR: ' || sqlerrm);
  end;
  reset role;
  return r;
end;
$$;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;
create function pg_temp.post(n text, author text, body text, ago interval) returns void language sql as $$
  insert into social.posts (id, author_id, body, created_at) values (pg_temp.u(n), pg_temp.u(author), body, now() - ago);
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'int-' || n || '@example.test', now(), '{}' from unnest(array['0001', '0002', '0003']) n;
reset role;
update public.profiles p set username = 'int_' || n, display_name = 'Int ' || n from unnest(array['0001', '0002', '0003']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'int-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'int-test') from unnest(array['0002', '0003']) n;

-- ===========================================================================
-- 1. Everything off: no snapshot without an active taxonomy; the observed
--    profile answers nothing; the backfill is refused.
do $$
begin
  if taxonomy.classifier_snapshot() is not null then
    raise exception 'FAIL: integration: a snapshot exists with no active taxonomy';
  end if;
  if (pg_temp.call_as('0002', 'select public.app_observed_creator_profile()') ->> 'available')::boolean is distinct from false
     or pg_temp.call_as('0002', 'select public.app_observed_creator_profile()') ->> 'opt_in' is distinct from 'pending_p18' then
    raise exception 'FAIL: integration: the observed profile answered while switched off, or P18 is not marked pending';
  end if;
  if pg_temp.call_as('0001', 'select public.app_founder_classification_backfill(10, ''backfill test'')') #>> '{}' !~ 'unavailable' then
    raise exception 'FAIL: integration: the backfill ran while content_classification is off';
  end if;
  raise notice 'PASS: integration: switched off: no snapshot without an active taxonomy, no observed profile (P18 pending), no backfill';
end $$;

-- ===========================================================================
-- 2. The snapshot from an active taxonomy.
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "int-1", "source": {},
  "nodes": [
    {"id": "int.stories", "kind": "interest", "label": "Stories"},
    {"id": "int.career", "kind": "interest", "label": "Career"},
    {"id": "int.faith", "kind": "interest", "label": "Faith"},
    {"id": "top.celebrations", "kind": "topic", "parent": "int.stories", "label": "Celebrations", "synonyms": ["birthday", "party"]},
    {"id": "top.career_growth", "kind": "topic", "parent": "int.career", "label": "Career growth", "synonyms": ["promotion"]},
    {"id": "top.faith_spirituality", "kind": "topic", "parent": "int.faith", "label": "Faith", "sensitivity": "high"},
    {"id": "top.old_topic", "kind": "topic", "parent": "int.stories", "label": "Old", "status": "deprecated"},
    {"id": "pur.equip", "kind": "purpose", "label": "Equip"},
    {"id": "pur.express", "kind": "purpose", "label": "Express"},
    {"id": "pur.ask", "kind": "purpose", "label": "Ask", "status": "proposed"},
    {"id": "prb.career_stagnation", "kind": "problem", "label": "Career stagnation", "synonyms": ["stuck at work"]},
    {"id": "prb.debt_stress", "kind": "problem", "label": "Debt stress", "sensitivity": "high"},
    {"id": "out.career_progress", "kind": "outcome", "label": "Career progress"},
    {"id": "per.personal_experience", "kind": "perspective", "label": "Personal experience"},
    {"id": "bkg.professional", "kind": "background_type", "label": "Professional"}
  ]}$j$, 'test', 'integration test taxonomy'), 'test', 'integration test taxonomy');
do $$
declare
  s jsonb := taxonomy.classifier_snapshot();
  sorted jsonb;
begin
  -- Facet lists compared as sets (the snapshot keeps the release's order).
  sorted := (select jsonb_object_agg(k, (select coalesce(jsonb_agg(x order by x), '[]'::jsonb) from jsonb_array_elements_text(v) x))
             from jsonb_each(s -> 'facets') e(k, v));
  s := jsonb_set(s, '{facets}', sorted);
  if s ->> 'version' <> 'int-1'
     or s -> 'facets' -> 'topic' <> '["top.career_growth", "top.celebrations", "top.faith_spirituality"]'::jsonb
     or s -> 'facets' -> 'purpose' <> '["pur.equip", "pur.express"]'::jsonb
     or s -> 'facets' -> 'problem' <> '["prb.career_stagnation", "prb.debt_stress"]'::jsonb
     or s -> 'facets' -> 'outcome' <> '[]'::jsonb
     or s -> 'facets' -> 'perspective' <> '["per.personal_experience"]'::jsonb
     or s -> 'sensitive' <> '["prb.debt_stress", "top.faith_spirituality"]'::jsonb
     or s -> 'keywords' -> 'top.celebrations' <> '["birthday", "party"]'::jsonb
     or s -> 'keywords' ? 'top.faith_spirituality' then
    raise exception 'FAIL: integration: the snapshot is not the active taxonomy''s classifier ids (%)', s;
  end if;
  if intel.taxonomy_snapshot() is distinct from taxonomy.classifier_snapshot() or intel.current_taxonomy_version() <> 'int-1' then
    raise exception 'FAIL: integration: stream B does not read the snapshot through its contract';
  end if;
  raise notice 'PASS: integration: the snapshot offers the active version''s active topics, purposes, problems and perspectives (no outcomes, no proposed or deprecated ids), marks high-sensitivity ids, and stream B reads it as the taxonomy version';
end $$;

-- ===========================================================================
-- 3. The backfill: existing posts (published before the switch), newest first,
--    capped by the count and the spend gate, idempotent, founder only.
select pg_temp.post('0a01', '0002', 'Happy birthday to my sister, party tonight', interval '5 days');
select pg_temp.post('0a02', '0002', 'Three tips that got my promotion after years stuck at work', interval '4 days');
select pg_temp.post('0a03', '0002', 'Grateful for my faith community this week', interval '3 days');
select pg_temp.post('0a04', '0003', 'Another member''s post about a party', interval '2 days');
select pg_temp.post('0a05', '0003', 'A deleted post', interval '1 day');
update social.posts set deleted_at = now() where id = pg_temp.u('0a05');
set constraints all immediate;
select pg_temp.switch('content_classification', true);
do $$
begin
  if exists (select 1 from intel.classification_jobs j join social.posts p on p.id = j.post_id where p.author_id in (pg_temp.u('0002'), pg_temp.u('0003'))) then
    raise exception 'FAIL: integration: posts published while the switch was off have jobs';
  end if;
  if pg_temp.call_as('0002', 'select public.app_founder_classification_backfill(10, ''backfill test'')') #>> '{}' !~ 'not_founder' then
    raise exception 'FAIL: integration: a member ran the backfill';
  end if;
  if pg_temp.call_as('0001', 'select public.app_founder_classification_backfill(10, ''x'')') #>> '{}' !~ 'reason_required'
     or pg_temp.call_as('0001', 'select public.app_founder_classification_backfill(0, ''backfill test'')') #>> '{}' !~ 'invalid_request'
     or pg_temp.call_as('0001', 'select public.app_founder_classification_backfill(501, ''backfill test'')') #>> '{}' !~ 'invalid_request' then
    raise exception 'FAIL: integration: the backfill took no reason or an out-of-range count';
  end if;
  -- No caps set: the spend gate is closed.
  if pg_temp.call_as('0001', 'select public.app_founder_classification_backfill(10, ''backfill test'')') #>> '{}' !~ 'backfill_refused' then
    raise exception 'FAIL: integration: the backfill ran with no spend caps set';
  end if;
  raise notice 'PASS: integration: backfill: founder only, with a reason and 1 to 500 posts, refused while the spend gate is closed';
end $$;
-- Caps above what other tests in this database already spent today (their stub runs record spend).
create temporary table spent as select coalesce(sum(cost_micro_usd), 0) / 1000000.0 as usd from intel.spend_ledger where day = (now() at time zone 'utc')::date;
update intel.settings set daily_cap_usd = (select usd from spent) + 1, monthly_cap_usd = (select usd from spent) + 100 where id;
-- Only this test's posts are eligible: other tests' live posts are marked done for their current words
-- (what an earlier pass would leave), and their waiting jobs finished (all rolled back at the end).
update intel.classification_jobs set status = 'done', outcome = 'superseded', finished_at = now() where status in ('queued', 'failed', 'running');
insert into intel.classification_jobs (post_id, content_hash, taxonomy_version, reason, status, outcome, finished_at)
select p.id, intel.content_hash(intel.classifier_input(p.id)), 'int-1', 'publish', 'done', 'unclassified', now()
from social.posts p where p.author_id not in (pg_temp.u('0002'), pg_temp.u('0003')) and p.deleted_at is null
on conflict do nothing;
do $$
declare
  r jsonb;
begin
  r := pg_temp.call_as('0001', 'select public.app_founder_classification_backfill(2, ''backfill newest two'')');
  if (r ->> 'queued')::integer is distinct from 2
     or (select array_agg(j.post_id order by j.post_id) from intel.classification_jobs j where j.status = 'queued' and j.reason = 'manual')
        is distinct from array[pg_temp.u('0a03'), pg_temp.u('0a04')] then
    raise exception 'FAIL: integration: the backfill did not queue the two newest live posts (%)', r;
  end if;
  r := pg_temp.call_as('0001', 'select public.app_founder_classification_backfill(10, ''backfill the rest'')');
  if (r ->> 'queued')::integer is distinct from 2 or exists (select 1 from intel.classification_jobs where post_id = pg_temp.u('0a05'))
     or (select count(*) from intel.classification_jobs j where j.reason = 'manual' and j.post_id in (pg_temp.u('0a01'), pg_temp.u('0a02'))) <> 2 then
    raise exception 'FAIL: integration: the second backfill did not queue exactly the remaining live posts (%)', r;
  end if;
  r := pg_temp.call_as('0001', 'select public.app_founder_classification_backfill(10, ''backfill again'')');
  if (r ->> 'queued')::integer is distinct from 0 or (select count(*) from intel.classification_jobs j where j.reason = 'manual') <> 4 then
    raise exception 'FAIL: integration: a repeated backfill queued again (%)', r;
  end if;
  if (select count(*) from intel.admin_events where action = 'backfill_queued' and actor = 'founder:' || pg_temp.u('0001')) <> 3 then
    raise exception 'FAIL: integration: the backfills were not recorded';
  end if;
  raise notice 'PASS: integration: backfill: newest live posts first, capped by the count, deleted posts never, idempotent, every run recorded with its reason';
end $$;
-- The budget cap: with a price, only what the remaining daily budget buys after the waiting jobs.
delete from intel.classification_jobs where reason = 'manual' and post_id in (pg_temp.u('0a01'), pg_temp.u('0a02'));
-- Estimate per post: 5000 x 10 + 1024 x 40 = 90,960 micro-USD. Daily cap 0.5 USD: 5 posts, 2 already waiting: 3 at most.
update intel.settings set price_input_per_mtok_usd = 10, price_output_per_mtok_usd = 40, daily_cap_usd = (select usd from spent) + 0.5 where id;
do $$
declare
  r jsonb := pg_temp.call_as('0001', 'select public.app_founder_classification_backfill(500, ''backfill within budget'')');
begin
  if (r ->> 'cap')::integer is distinct from 3 or (r ->> 'queued')::integer is distinct from 2 or (r ->> 'estimate_micro_usd')::bigint is distinct from 90960 then
    raise exception 'FAIL: integration: the backfill was not capped by the remaining budget (%)', r;
  end if;
  update intel.settings set daily_cap_usd = (select usd from spent) + 0.05 where id;
  if pg_temp.call_as('0001', 'select public.app_founder_classification_backfill(500, ''over budget'')') #>> '{}' !~ 'backfill_refused' then
    raise exception 'FAIL: integration: the backfill ran past the daily cap';
  end if;
  raise notice 'PASS: integration: backfill: capped by what the remaining daily budget buys after the waiting jobs, refused once a post would pass the cap';
end $$;
update intel.settings set price_input_per_mtok_usd = 0, price_output_per_mtok_usd = 0, daily_cap_usd = (select usd from spent) + 1 where id;

-- ===========================================================================
-- 4. The observed creator profile.
-- The creator's declared profile, to prove the observed one never touches it.
select pg_temp.switch('creator_profiles', true);
select pg_temp.call_as('0002', $s$select public.app_set_creator_profile('{"purposes": ["pur.express"], "subjects": ["int.faith"],
  "background": [{"type": "bkg.professional", "subject": "int.career", "public": false}]}'::jsonb)$s$);
create temporary table declared as select pg_temp.call_as('0002', 'select public.app_my_creator_profile()') as v;
-- Labels as the worker stores them (accepted, review, removed), on live posts.
insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, confidence, source, review_state, taxonomy_version)
select pg_temp.u(p), intel.content_hash(intel.classifier_input(pg_temp.u(p))), f, n, 'explicit', 0.9, 'ai', st, 'int-1'
from (values ('0a01', 'topic', 'top.celebrations', 'accepted'),
             ('0a01', 'purpose', 'pur.express', 'accepted'),
             ('0a02', 'topic', 'top.career_growth', 'accepted'),
             ('0a02', 'purpose', 'pur.equip', 'needs_review'),
             ('0a02', 'problem', 'prb.career_stagnation', 'accepted'),
             ('0a02', 'perspective', 'per.personal_experience', 'accepted'),
             ('0a03', 'topic', 'top.faith_spirituality', 'accepted'),
             ('0a03', 'topic', 'top.celebrations', 'removed'),
             ('0a03', 'purpose', 'pur.express', 'confirmed'),
             ('0a04', 'topic', 'top.celebrations', 'accepted')) v(p, f, n, st);
do $$
declare
  me jsonb := pg_temp.call_as('0002', 'select public.app_observed_creator_profile()');
  fo jsonb := pg_temp.call_as('0001', format('select public.app_observed_creator_profile(%L)', pg_temp.u('0002')));
begin
  if jsonb_typeof(me) is distinct from 'object' or jsonb_typeof(fo) is distinct from 'object' then
    raise exception 'FAIL: integration: the observed profile was refused (% / %)', me, fo;
  end if;
  if not (me ->> 'available')::boolean or me ->> 'viewer' <> 'self' or (me ->> 'includes_shadow')::boolean or me ->> 'opt_in' <> 'pending_p18'
     or (me ->> 'live_posts')::integer <> 3 or (me ->> 'classified_posts')::integer <> 3
     or (select jsonb_agg(jsonb_build_array(t ->> 'id', (t ->> 'posts')::integer) order by t ->> 'id') from jsonb_array_elements(me -> 'topics') t)
        <> '[["top.career_growth", 1], ["top.celebrations", 1]]'::jsonb
     or (select jsonb_agg(jsonb_build_array(t ->> 'id', (t ->> 'posts')::integer) order by t ->> 'id') from jsonb_array_elements(me -> 'purposes') t)
        <> '[["pur.express", 2]]'::jsonb
     or (me ->> 'withheld_sensitive_topics')::integer <> 1
     or me::text ~ '(prb\.|per\.|top\.faith|int\.faith|bkg\.)' then
    raise exception 'FAIL: integration: the creator''s observed profile is not their accepted and confirmed topics and purposes (%)', me;
  end if;
  if fo ->> 'viewer' <> 'founder' or not (fo ->> 'includes_shadow')::boolean
     or not exists (select 1 from jsonb_array_elements(fo -> 'purposes') t where t ->> 'id' = 'pur.equip' and (t ->> 'shadow')::boolean)
     or fo::text ~ '(prb\.|per\.|top\.faith)' then
    raise exception 'FAIL: integration: the founder''s view does not add the unreviewed shadow labels (%)', fo;
  end if;
  if pg_temp.call_as('0003', format('select public.app_observed_creator_profile(%L)', pg_temp.u('0002'))) #>> '{}' !~ 'not_founder' then
    raise exception 'FAIL: integration: another member read a creator''s observed profile';
  end if;
  if pg_temp.call_as('0002', 'select public.app_my_creator_profile()') is distinct from (select v from declared)
     or (select v from declared) -> 'purposes' -> 0 ->> 'id' <> 'pur.express' then
    raise exception 'FAIL: integration: the declared profile changed';
  end if;
  raise notice 'PASS: integration: observed profile: the creator sees topics and purposes of accepted and confirmed labels on live posts (no problems, perspectives or high-sensitivity topics); the founder also sees shadow labels; nobody else; the declared profile is unchanged';
end $$;
-- Deleting a post removes its labels; switching creator_profiles off hides the observed profile.
update social.posts set deleted_at = now() where id = pg_temp.u('0a01');
do $$
declare
  me jsonb := pg_temp.call_as('0002', 'select public.app_observed_creator_profile()');
begin
  if (me ->> 'live_posts')::integer is distinct from 2 or exists (select 1 from intel.post_labels where post_id = pg_temp.u('0a01'))
     or exists (select 1 from jsonb_array_elements(me -> 'topics') t where t ->> 'id' = 'top.celebrations') then
    raise exception 'FAIL: integration: a deleted post still counts in the observed profile (%)', me;
  end if;
  perform pg_temp.switch('creator_profiles', false);
  if (pg_temp.call_as('0002', 'select public.app_observed_creator_profile()') ->> 'available')::boolean is distinct from false
     or (pg_temp.call_as('0001', format('select public.app_observed_creator_profile(%L)', pg_temp.u('0002'))) ->> 'available')::boolean is distinct from false then
    raise exception 'FAIL: integration: the observed profile answered with creator_profiles off';
  end if;
  raise notice 'PASS: integration: observed profile: a deleted post drops out at once; nothing is answered while creator_profiles is off';
end $$;

rollback;
