-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 stream B (20270105000000):
-- the content classification queue, built inactive behind the
-- content_classification switch (created off).
--
--   F = ...0b520001 founder   A = 0002 author   B = 0003 another member
\set ON_ERROR_STOP on

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b52' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon, service_role;
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.err(text) to authenticated, anon, service_role;
create function pg_temp.as_member(n text) returns void language sql as $$
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_member(text) to authenticated, anon;
-- Runs one statement as a member (or the service role) and returns its jsonb answer, or the error text.
create function pg_temp.call_as(m text, sql text) returns jsonb language plpgsql as $$
declare
  r jsonb;
begin
  if m = 'service' then
    set local role service_role;
  else
    perform pg_temp.as_member(m);
    set local role authenticated;
  end if;
  begin
    execute sql into r;
  exception when others then
    r := pg_catalog.to_jsonb('ERROR: ' || sqlerrm);
  end;
  reset role;
  return r;
end;
$$;
create function pg_temp.svc(sql text) returns jsonb language sql as $$ select pg_temp.call_as('service', sql) $$;
create function pg_temp.jobs(p text) returns text language sql as $$
  select coalesce(string_agg(j.reason || ':' || j.status || coalesce(':' || j.outcome, ''), ',' order by j.id), '')
  from intel.classification_jobs j where j.post_id = pg_temp.u(p);
$$;
create function pg_temp.set_switch(on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = 'content_classification';
$$;

-- ===========================================================================
-- 0. Created off, with placeholder settings and no caps.
do $$
begin
  if (select enabled from ops.feature_switches where feature = 'content_classification') is distinct from false
     or (select updated_by from ops.feature_switches where feature = 'content_classification') <> 'migration'
     or exists (select 1 from ops.feature_switch_events where feature = 'content_classification') then
    raise exception 'FAIL: classification: the switch was not created off by the migration';
  end if;
  if (select daily_cap_usd from intel.settings) is not null or (select monthly_cap_usd from intel.settings) is not null
     or (select provider from intel.settings) <> 'stub' or (select taxonomy_version from intel.settings) is not null
     or not (select shadow_mode from intel.settings) then
    raise exception 'FAIL: classification: settings are not the safe defaults (no caps, stub, no taxonomy, shadow mode)';
  end if;
  raise notice 'PASS: classification: switch created off; no caps, the stub provider, no taxonomy version and shadow mode by default';
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'cls-' || n || '@example.test', now(), '{}' from unnest(array['0001', '0002', '0003']) n;
reset role;
update public.profiles p set username = 'cls_' || n, display_name = 'Cls ' || n from unnest(array['0001', '0002', '0003']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'cls-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'cls-test') from unnest(array['0002', '0003']) n;

-- ===========================================================================
-- 1. Switch off: publishing and editing queue nothing.
insert into social.posts (id, author_id, body) values (pg_temp.u('00a0'), pg_temp.u('0002'), 'Celebrating ten years of marriage today');
update social.posts set body = 'A completely different post about pasta recipes', edited_at = now() where id = pg_temp.u('00a0');
do $$
begin
  if exists (select 1 from intel.classification_jobs) then
    raise exception 'FAIL: classification: jobs were queued while the switch is off';
  end if;
  raise notice 'PASS: classification: switch off: a publish and a material edit queue nothing';
end $$;

-- ===========================================================================
-- 2. Switch on: publish queues one job; edits only when material; photo
--    descriptions are part of the input (deferred trigger).
select pg_temp.set_switch(true);
update intel.settings set taxonomy_version = 'tx-0.1' where id;
insert into social.posts (id, author_id, body) values (pg_temp.u('00a1'), pg_temp.u('0002'), 'Celebrating ten years of marriage today with my wife');
insert into social.posts (id, author_id, body) values (pg_temp.u('00a2'), pg_temp.u('0002'), 'Five tips for a budget that works');
begin;
insert into social.posts (id, author_id, body, media_kind) values (pg_temp.u('00a3'), pg_temp.u('0002'), '', 'photo');
insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at)
values (pg_temp.u('0aa3'), pg_temp.u('0002'), 'photo', pg_temp.u('0002')::text || '/' || pg_temp.u('0aa3')::text || '.jpg',
        pg_temp.u('0002')::text || '/' || pg_temp.u('0aa3')::text || '-feed.jpg', 'published', 1600, 1067, 300000, 90000, now());
insert into social.post_media (post_id, upload_id, kind, description) values (pg_temp.u('00a3'), pg_temp.u('0aa3'), 'photo', 'Sunset at the lake with our kids');
commit;
do $$
begin
  if pg_temp.jobs('00a1') <> 'publish:queued' or pg_temp.jobs('00a2') <> 'publish:queued' or pg_temp.jobs('00a3') <> 'publish:queued' then
    raise exception 'FAIL: classification: a publish did not queue exactly one job (% / % / %)', pg_temp.jobs('00a1'), pg_temp.jobs('00a2'), pg_temp.jobs('00a3');
  end if;
  if (select content_hash from intel.classification_jobs where post_id = pg_temp.u('00a3'))
     <> encode(sha256(convert_to('Sunset at the lake with our kids', 'UTF8')), 'hex') then
    raise exception 'FAIL: classification: a photo post''s job is not keyed to its description';
  end if;
  if (select taxonomy_version from intel.classification_jobs where post_id = pg_temp.u('00a1')) <> 'tx-0.1' then
    raise exception 'FAIL: classification: the job does not carry the taxonomy version';
  end if;
  raise notice 'PASS: classification: switch on: each publish queues one job at the taxonomy version; a photo''s description is its input';
end $$;

-- Not material: punctuation, case, whitespace, emoji, the topic, the edit time.
update social.posts set body = 'Celebrating TEN years of marriage today,   with my wife!! 🎉', edited_at = now() where id = pg_temp.u('00a1');
update social.posts set topic = 'family', edited_at = now() where id = pg_temp.u('00a1');
do $$
begin
  if pg_temp.jobs('00a1') <> 'publish:queued' then
    raise exception 'FAIL: classification: a non-material edit queued a job (%)', pg_temp.jobs('00a1');
  end if;
  raise notice 'PASS: classification: punctuation, case, spacing, emoji and topic changes queue nothing';
end $$;
-- Material: a rewrite. The waiting job of the old text is superseded.
update social.posts set body = 'My favourite pasta recipe for busy weeknights', edited_at = now() where id = pg_temp.u('00a1');
do $$
begin
  if pg_temp.jobs('00a1') <> 'publish:done:superseded,material_edit:queued' then
    raise exception 'FAIL: classification: a material edit did not queue a new job and supersede the old one (%)', pg_temp.jobs('00a1');
  end if;
  raise notice 'PASS: classification: a material edit queues a new job and supersedes the waiting one';
end $$;
-- Back to the marriage text for the labelling steps below (material again).
update social.posts set body = 'Celebrating ten years of marriage today with my wife', edited_at = now() where id = pg_temp.u('00a1');

-- The rule in SQL matches validator.ts (the same vectors as validator.test.ts).
do $$
declare
  c record;
begin
  for c in select * from (values
    ('Celebrating 10 years of marriage today', 'Celebrating 10 years of marriage today!!', false),
    ('  Hello   world  ', 'hello world', false),
    ('Great run this morning', 'Great run this morning ' || U&'\+01F3C3\200D\2642\FE0F\+01F525', false),
    ('', 'Sunset at the lake with my kids', true),
    ('Five ways we stopped arguing about money at home', 'Five ways we stopped arguing about money at hme', false),
    ('Five ways we stopped arguing about money', 'My favourite pasta recipe for busy weeknights', true),
    ('ok', 'ok', false),
    ('a b c', 'a b c d', true),
    (U&'Caf\00E9 ouvert', U&'CAF\00C9 ouvert', false),
    (U&'\FB01ne day out here today', 'fine day out here today', false)) v(a, b, want) loop
    if intel.is_material_edit(c.a, c.b) is distinct from c.want then
      raise exception 'FAIL: classification: is_material_edit(%, %) should be %', c.a, c.b, c.want;
    end if;
  end loop;
  raise notice 'PASS: classification: the SQL material edit rule gives the same answers as the worker''s on all 10 shared vectors';
end $$;

-- ===========================================================================
-- 3. The worker (service role): no caps, no claim; the founder sets them.
do $$
begin
  if pg_temp.svc('select public.svc_classify_claim(10)')->>'state' <> 'caps_not_set'
     or jsonb_array_length(pg_temp.svc('select public.svc_classify_claim(10)')->'jobs') <> 0 then
    raise exception 'FAIL: classification: jobs were claimed without spend caps';
  end if;
  if pg_temp.call_as('0002', 'select public.svc_classify_claim(10)')::text !~ 'permission denied' then
    raise exception 'FAIL: classification: a member can claim jobs';
  end if;
  if pg_temp.call_as('0002', $q$select to_jsonb(public.app_founder_set_classification_settings(1, 10, 0.85, 0.7, true, 'stub', 'stub-keyword-v1', 'p0', 'tx-0.1', 'test caps'))$q$)::text !~ 'not_founder' then
    raise exception 'FAIL: classification: a member can change the settings';
  end if;
  if pg_temp.call_as('0001', $q$select to_jsonb(public.app_founder_set_classification_settings(1, 10, 0.7, 0.85, true, 'stub', 'stub-keyword-v1', 'p0', 'tx-0.1', 'bad'))$q$)::text !~ 'invalid_request' then
    raise exception 'FAIL: classification: thresholds in the wrong order were accepted';
  end if;
  perform pg_temp.call_as('0001', $q$select to_jsonb(public.app_founder_set_classification_settings(1, 10, 0.85, 0.7, true, 'stub', 'stub-keyword-v1', 'p0', 'tx-0.1', 'local test caps'))$q$);
  if (select daily_cap_usd from intel.settings) <> 1 or not exists (select 1 from intel.admin_events where action = 'settings_changed' and reason = 'local test caps') then
    raise exception 'FAIL: classification: the founder''s settings were not stored and recorded';
  end if;
  raise notice 'PASS: classification: nothing is claimed until caps are set; only the founder sets them (validated, recorded); members cannot claim';
end $$;

create temp table claimed (n int, data jsonb);
grant all on claimed to service_role;
insert into claimed select 1, pg_temp.svc('select public.svc_classify_claim(2)');
insert into claimed select 2, pg_temp.svc('select public.svc_classify_claim(10)');
do $$
declare
  c1 jsonb := (select data from claimed where n = 1);
  c2 jsonb := (select data from claimed where n = 2);
  j jsonb;
begin
  if c1->>'state' <> 'ok' or jsonb_array_length(c1->'jobs') <> 2 or jsonb_array_length(c2->'jobs') <> 1 then
    raise exception 'FAIL: classification: claim did not lease 2 then the remaining 1 (% / %)', c1, c2;
  end if;
  if exists (select 1 from jsonb_array_elements(c1->'jobs') a, jsonb_array_elements(c2->'jobs') b where a->'id' = b->'id') then
    raise exception 'FAIL: classification: a leased job was claimed twice';
  end if;
  for j in select * from jsonb_array_elements((c1->'jobs') || (c2->'jobs')) loop
    -- From B2 (20270109000000) a job also carries its words as typed segments: the same words, split
    -- by kind (body, photo description, video caption), and nothing else.
    if (select array_agg(k order by k) from jsonb_object_keys(j - 'segments') k) <> array['attempts', 'content_hash', 'content_type', 'id', 'input', 'lease', 'taxonomy_version']
       or (j ? 'segments' and (to_regclass('intel.label_proposals') is null
           or jsonb_typeof(j->'segments') <> 'array'
           or exists (select 1 from jsonb_array_elements(j->'segments') s
                      where (select array_agg(k order by k) from jsonb_object_keys(s) k) <> array['kind', 'text']
                         or s->>'kind' not in ('body', 'photo_description', 'video_caption'))
           or (select string_agg(s->>'text', E'\n' order by o) from jsonb_array_elements(j->'segments') with ordinality t(s, o)) is distinct from j->>'input')) then
      raise exception 'FAIL: classification: a claimed job carries more than the post''s words: %', j;
    end if;
    if j::text ~ (pg_temp.u('0002')::text) then
      raise exception 'FAIL: classification: a claimed job names the author';
    end if;
  end loop;
  if (c2->'jobs'->0->>'content_type') <> 'text' or not exists (select 1 from jsonb_array_elements((c1->'jobs') || (c2->'jobs')) x where x->>'content_type' = 'photo_caption' and x->>'input' = 'Sunset at the lake with our kids') then
    raise exception 'FAIL: classification: content types or inputs are wrong';
  end if;
  if exists (select 1 from intel.classification_jobs where status = 'running' and (attempts <> 1 or lease_token is null or leased_until <= now())) then
    raise exception 'FAIL: classification: a claimed job is not leased with one attempt';
  end if;
  raise notice 'PASS: classification: claims lease each job once (newest first, batch limit), carrying only content type, words, hash and version';
end $$;

-- Completing: wrong lease, a clean result, unknown ids, retry to dead, stale.
create function pg_temp.job_of(p text) returns jsonb language sql as $$
  select x from claimed c, jsonb_array_elements(c.data->'jobs') x
  where (x->>'id')::bigint = (select max(id) from intel.classification_jobs where post_id = pg_temp.u(p) and status = 'running') limit 1;
$$;
create function pg_temp.complete(p text, result jsonb, lease text default null) returns text language plpgsql as $$
declare
  j jsonb := pg_temp.job_of(p);
begin
  return pg_temp.svc(format('select to_jsonb(public.svc_classify_complete(%s, %L, %L::jsonb))', j->>'id', coalesce(lease, j->>'lease'),
                            (jsonb_build_object('content_hash', j->>'content_hash', 'taxonomy_version', j->>'taxonomy_version',
                                                'provider', 'stub', 'model', 'stub-keyword-v1') || result)::text)) #>> '{}';
end;
$$;
do $$
declare
  r text;
begin
  r := pg_temp.complete('00a1', '{"outcome": "unclassified"}', '00000000-0000-4000-8000-000000000000');
  if r <> 'lease_lost' then
    raise exception 'FAIL: classification: a result with another lease was accepted (%)', r;
  end if;
  r := pg_temp.complete('00a1', '{"outcome": "labelled", "decision": "accepted", "reasons": [],
     "labels": [{"facet": "topic", "id": "top.marriage", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"},
                {"facet": "purpose", "id": "pur.express", "role": "primary", "evidence": "implied", "confidence": 0.78, "decision": "needs_review"}],
     "usage": {"input_tokens": 12, "output_tokens": 30, "cost_micro_usd": 7}}');
  if r <> 'stored' or pg_temp.jobs('00a1') !~ 'material_edit:done:accepted'
     or (select string_agg(facet || ':' || node_id || ':' || review_state || ':' || source, ',' order by facet) from intel.post_labels where post_id = pg_temp.u('00a1'))
        <> 'purpose:pur.express:needs_review:ai,topic:top.marriage:accepted:ai'
     or not exists (select 1 from intel.spend_ledger where cost_micro_usd = 7 and provider = 'stub') then
    raise exception 'FAIL: classification: a clean result was not stored with its labels and spend (%; %)', r, pg_temp.jobs('00a1');
  end if;
  if (select topic from social.posts where id = pg_temp.u('00a1')) is distinct from 'family' then
    raise exception 'FAIL: classification: the post''s own topic changed';
  end if;
  raise notice 'PASS: classification: a result needs its own lease; labels stored with provenance, spend recorded, posts.topic untouched';
end $$;

-- The database checks ids again: a malformed id is never stored and sends the post to review.
do $$
declare
  r text;
begin
  r := pg_temp.complete('00a2', '{"outcome": "labelled", "decision": "accepted",
     "labels": [{"facet": "topic", "id": "top.budgeting", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"},
                {"facet": "topic", "id": "Robert''); drop table x;--", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"},
                {"facet": "mood", "id": "top.sports", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"}]}');
  if r <> 'stored' or (select string_agg(node_id || ':' || review_state, ',') from intel.post_labels where post_id = pg_temp.u('00a2')) <> 'top.budgeting:needs_review'
     or not (select 'db_unknown_id' = any (reasons) from intel.classification_jobs where post_id = pg_temp.u('00a2'))
     or (select outcome from intel.classification_jobs where post_id = pg_temp.u('00a2')) <> 'needs_review' then
    raise exception 'FAIL: classification: unknown ids were stored or did not force review';
  end if;
  raise notice 'PASS: classification: the database drops ids it cannot accept and sends the post to review';
end $$;

-- Retry with backoff, then dead.
do $$
declare
  r text;
  i int;
  j bigint := (select id from intel.classification_jobs where post_id = pg_temp.u('00a3'));
begin
  r := pg_temp.complete('00a3', '{"outcome": "retry", "error": "rate_limited"}');
  if r <> 'retry' or (select status from intel.classification_jobs where id = j) <> 'failed'
     or (select next_attempt_at from intel.classification_jobs where id = j) < now() + interval '50 seconds' then
    raise exception 'FAIL: classification: a retry did not back off (%)', r;
  end if;
  if jsonb_array_length(pg_temp.svc('select public.svc_classify_claim(10)')->'jobs') <> 0 then
    raise exception 'FAIL: classification: a job was claimed again before its backoff ended';
  end if;
  for i in 2..5 loop
    update intel.classification_jobs set next_attempt_at = now() - interval '1 second' where id = j;
    delete from claimed;
    insert into claimed select 9, pg_temp.svc('select public.svc_classify_claim(10)');
    r := pg_temp.complete('00a3', '{"outcome": "retry", "error": "overloaded"}');
  end loop;
  if r <> 'dead' or (select status || ':' || attempts || ':' || last_error from intel.classification_jobs where id = j) <> 'dead:5:overloaded' then
    raise exception 'FAIL: classification: five failed attempts did not end in the dead letter (%: %)', r, (select status || ':' || attempts from intel.classification_jobs where id = j);
  end if;
  raise notice 'PASS: classification: failures back off (1, 5, 25, 120 minutes) and the fifth failure is dead';
end $$;

-- Stale: the post changed materially while the call was out.
insert into social.posts (id, author_id, body) values (pg_temp.u('00a4'), pg_temp.u('0002'), 'Our weekend hike in the mountains');
delete from claimed;
insert into claimed select 3, pg_temp.svc('select public.svc_classify_claim(10)');
update social.posts set body = 'Learning to bake sourdough bread at home', edited_at = now() where id = pg_temp.u('00a4');
do $$
declare
  r text := pg_temp.complete('00a4', '{"outcome": "labelled", "decision": "accepted", "labels": [{"facet": "topic", "id": "top.outdoors", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"}]}');
begin
  if r <> 'stale' or exists (select 1 from intel.post_labels where post_id = pg_temp.u('00a4'))
     or pg_temp.jobs('00a4') <> 'publish:done:superseded,material_edit:queued' then
    raise exception 'FAIL: classification: a result for changed text was stored (%; %)', r, pg_temp.jobs('00a4');
  end if;
  raise notice 'PASS: classification: a result for text that changed meanwhile is discarded; the new text''s job waits';
end $$;

-- ===========================================================================
-- 4. The gate: caps and the kill switch.
do $$
begin
  if (pg_temp.svc('select public.svc_classify_gate(999999)')->>'state') <> 'daily_cap_reached' then
    raise exception 'FAIL: classification: a call above the daily cap was allowed';
  end if;
  insert into intel.spend_ledger (provider, model, cost_micro_usd) values ('stub', 'stub-keyword-v1', 1000000);
  if pg_temp.svc('select public.svc_classify_claim(10)')->>'state' <> 'daily_cap_reached' then
    raise exception 'FAIL: classification: jobs were claimed with the daily cap reached';
  end if;
  update intel.settings set daily_cap_usd = 5 where id;
  insert into intel.spend_ledger (provider, model, cost_micro_usd) values ('stub', 'stub-keyword-v1', 9000000);
  if pg_temp.svc('select public.svc_classify_gate(0)')->>'state' <> 'monthly_cap_reached' then
    raise exception 'FAIL: classification: the monthly cap is not enforced';
  end if;
  update intel.settings set daily_cap_usd = 100, monthly_cap_usd = 1000 where id;
  perform pg_temp.set_switch(false);
  if pg_temp.svc('select public.svc_classify_claim(10)')->>'state' <> 'off' or (pg_temp.svc('select public.svc_classify_gate(0)')->>'go')::boolean then
    raise exception 'FAIL: classification: the kill switch does not stop claims and calls';
  end if;
  perform pg_temp.set_switch(true);
  raise notice 'PASS: classification: the daily and monthly caps and the kill switch close the gate for claims and for each call';
end $$;

-- ===========================================================================
-- 5. The author: their own labels only; remove only; recorded; never added back.
do $$
declare
  mine jsonb := pg_temp.call_as('0002', format('select public.app_my_post_labels(%L)', pg_temp.u('00a1')));
  other jsonb := pg_temp.call_as('0003', format('select public.app_my_post_labels(%L)', pg_temp.u('00a1')));
  lbl bigint := (select id from intel.post_labels where post_id = pg_temp.u('00a1') and node_id = 'top.marriage');
begin
  if jsonb_array_length(mine) <> 2 or jsonb_array_length(other) <> 0 then
    raise exception 'FAIL: classification: labels are not the author''s alone (% / %)', mine, other;
  end if;
  if pg_temp.call_as('0003', format('select to_jsonb(public.app_remove_post_label(%s))', lbl))::text !~ 'not_found' then
    raise exception 'FAIL: classification: another member removed a label from someone else''s post';
  end if;
  perform pg_temp.call_as('0002', format('select to_jsonb(public.app_remove_post_label(%s))', lbl));
  if (select review_state from intel.post_labels where id = lbl) <> 'removed'
     or not exists (select 1 from intel.label_removals where post_id = pg_temp.u('00a1') and node_id = 'top.marriage' and removed_by = pg_temp.u('0002'))
     or jsonb_array_length(pg_temp.call_as('0002', format('select public.app_my_post_labels(%L)', pg_temp.u('00a1')))) <> 1 then
    raise exception 'FAIL: classification: the author''s removal was not applied and recorded';
  end if;
  perform pg_temp.set_switch(false);
  if jsonb_array_length(pg_temp.call_as('0002', format('select public.app_my_post_labels(%L)', pg_temp.u('00a1')))) <> 0
     or pg_temp.call_as('0002', format('select to_jsonb(public.app_remove_post_label(%s))', lbl))::text !~ 'unavailable' then
    raise exception 'FAIL: classification: member functions answer while the switch is off';
  end if;
  perform pg_temp.set_switch(true);
  raise notice 'PASS: classification: only the author sees and removes their post''s labels; the removal is recorded; nothing while switched off';
end $$;
-- A new AI run of the same post never adds the removed label back.
select intel.enqueue(pg_temp.u('00a1'), 'manual');
update intel.classification_jobs set status = 'queued', outcome = null, next_attempt_at = now() where post_id = pg_temp.u('00a1') and status = 'done' and outcome = 'accepted';
delete from claimed;
insert into claimed select 4, pg_temp.svc('select public.svc_classify_claim(10)');
do $$
declare
  r text := pg_temp.complete('00a1', '{"outcome": "labelled", "decision": "accepted",
     "labels": [{"facet": "topic", "id": "top.marriage", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"},
                {"facet": "topic", "id": "top.celebrations", "evidence": "explicit", "confidence": 0.9, "decision": "accepted"}]}');
begin
  if r <> 'stored' or (select string_agg(node_id || ':' || review_state, ',' order by node_id) from intel.post_labels where post_id = pg_temp.u('00a1'))
       <> 'top.celebrations:accepted,top.marriage:removed' then
    raise exception 'FAIL: classification: a rerun added back a removed label or kept stale suggestions (%)',
      (select string_agg(node_id || ':' || review_state, ',' order by node_id) from intel.post_labels where post_id = pg_temp.u('00a1'));
  end if;
  raise notice 'PASS: classification: a rerun replaces AI suggestions and never adds back what the author removed';
end $$;

-- ===========================================================================
-- 6. The founder: status, review (recorded), decisions, retrying the dead job.
do $$
declare
  st jsonb := pg_temp.call_as('0001', 'select public.app_founder_classification_status()');
  rv jsonb := pg_temp.call_as('0001', 'select public.app_founder_classification_review(20)');
  lbl bigint := (select id from intel.post_labels where post_id = pg_temp.u('00a2'));
  dead bigint := (select id from intel.classification_jobs where status = 'dead' limit 1);
begin
  if (st->>'enabled')::boolean is not true or (st->>'dead')::int <> 1 or (st->>'needs_review')::int < 1 or (st->>'spend_month_usd')::numeric < 10
     or st->>'taxonomy_source' <> 'settings' then
    raise exception 'FAIL: classification: the founder status is wrong: %', st;
  end if;
  if pg_temp.call_as('0002', 'select public.app_founder_classification_status()')::text !~ 'not_founder' then
    raise exception 'FAIL: classification: a member can read the founder status';
  end if;
  if not exists (select 1 from jsonb_array_elements(rv) x where x->>'post_id' = pg_temp.u('00a2')::text and x->>'text' = 'Five tips for a budget that works')
     or not exists (select 1 from intel.admin_events where action = 'review_viewed') then
    raise exception 'FAIL: classification: the review list is missing the post, or the view was not recorded: %', rv;
  end if;
  perform pg_temp.call_as('0001', format('select to_jsonb(public.app_founder_classification_decide(%s, %L, %L))', lbl, 'confirm', 'looks right'));
  if (select review_state from intel.post_labels where id = lbl) <> 'confirmed'
     or not exists (select 1 from intel.admin_events where action = 'label_confirmed' and target = lbl) then
    raise exception 'FAIL: classification: a founder decision was not applied and recorded';
  end if;
  perform pg_temp.call_as('0001', format('select to_jsonb(public.app_founder_classification_retry(%s, %L))', dead, 'provider back'));
  if (select status || ':' || attempts from intel.classification_jobs where id = dead) <> 'queued:0' then
    raise exception 'FAIL: classification: retrying a dead job did not queue it again';
  end if;
  raise notice 'PASS: classification: the founder sees status and the review list (view recorded), confirms a label and retries a dead job (recorded)';
end $$;

-- ===========================================================================
-- 7. Deletion: a post marked deleted loses its jobs, labels and removals at
--    once; a post deleted for good cascades.
update social.posts set deleted_at = now() where id = pg_temp.u('00a1');
delete from social.posts where id = pg_temp.u('00a2');
do $$
begin
  if exists (select 1 from intel.classification_jobs where post_id in (pg_temp.u('00a1'), pg_temp.u('00a2')))
     or exists (select 1 from intel.post_labels where post_id in (pg_temp.u('00a1'), pg_temp.u('00a2')))
     or exists (select 1 from intel.label_removals where post_id in (pg_temp.u('00a1'), pg_temp.u('00a2'))) then
    raise exception 'FAIL: classification: a deleted post kept its jobs, labels or removals';
  end if;
  raise notice 'PASS: classification: deleting a post (marked or for good) removes its jobs, labels and removals';
end $$;

-- ===========================================================================
-- 8. A classification problem never stops a publish: with the queue table
--    refusing every new job, publishing still works and nothing is queued.
alter table intel.classification_jobs add constraint test_break check (reason <> 'publish') not valid;
insert into social.posts (id, author_id, body) values (pg_temp.u('00a5'), pg_temp.u('0002'), 'Publishing still works');
alter table intel.classification_jobs drop constraint test_break;
do $$
begin
  if not exists (select 1 from social.posts where id = pg_temp.u('00a5')) or pg_temp.jobs('00a5') <> '' then
    raise exception 'FAIL: classification: a failure to queue stopped the publish, or queued anyway';
  end if;
  raise notice 'PASS: classification: a failure inside the trigger never stops a publish';
end $$;

-- Leave the switch as the migration made it.
select pg_temp.set_switch(false);
update intel.settings set daily_cap_usd = null, monthly_cap_usd = null, taxonomy_version = null where id;
