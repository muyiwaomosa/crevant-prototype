-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 round 3 stream A
-- (20270114000000): the classification budget and error controls fail closed
-- in the database itself.
--   1. The gate and the claim refuse when the switch is off, the caps are
--      unset or zero, the real provider switch is off, shadow mode is off, an
--      external provider has no prices, or the daily or monthly cap (or the
--      estimate of the next call) is reached.
--   2. Spend is recorded for every outcome (retry, unclassified, dead, a lost
--      lease), and a job that keeps failing ends in the dead letter after
--      max_attempts.
--   3. Shadow mode keeps accepted labels from Discover's readers.
-- One transaction, rolled back. No provider is called anywhere.
--
--   A = ...0b601002 author
\set ON_ERROR_STOP on
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000b601' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon, service_role;
create function pg_temp.svc(sql text) returns jsonb language plpgsql as $$
declare
  r jsonb;
begin
  set local role service_role;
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
-- Spend already in the ledger from earlier local tests (rolled back here, but the gate sums what is there).
create function pg_temp.today() returns bigint language sql as $$
  select coalesce(sum(cost_micro_usd), 0) from intel.spend_ledger where day = (now() at time zone 'utc')::date;
$$;
create function pg_temp.month() returns bigint language sql as $$
  select coalesce(sum(cost_micro_usd), 0) from intel.spend_ledger where day >= date_trunc('month', (now() at time zone 'utc')::date)::date;
$$;
-- Caps a given number of micro-USD above what is already spent.
create function pg_temp.caps(day_room bigint, month_room bigint) returns void language sql as $$
  update intel.settings set daily_cap_usd = (pg_temp.today() + day_room) / 1000000.0,
         monthly_cap_usd = greatest((pg_temp.month() + month_room) / 1000000.0, (pg_temp.today() + day_room) / 1000000.0) where id;
$$;
create function pg_temp.state(est bigint default 0) returns text language sql as $$ select intel.gate(est) ->> 'state' $$;
create function pg_temp.claim_state() returns text language sql as $$ select pg_temp.svc('select public.svc_classify_claim(10)') ->> 'state' $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values (pg_temp.u('5002'), 'fc-5002@example.test', now(), '{}');
reset role;
update public.profiles set username = 'fc_5002', display_name = 'Fc 5002' where id = pg_temp.u('5002');
select ops.grant_member_access(pg_temp.u('5002'), 'fan', 'fc-test');

select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "fc-1", "source": {},
  "nodes": [
    {"id": "int.money", "kind": "interest", "label": "Money"},
    {"id": "top.budgeting", "kind": "topic", "parent": "int.money", "label": "Budgeting", "synonyms": ["budget"]},
    {"id": "pur.equip", "kind": "purpose", "label": "Equip"},
    {"id": "per.personal_experience", "kind": "perspective", "label": "Personal experience"}
  ]}$j$, 'test', 'fail closed test taxonomy'), 'test', 'fail closed test taxonomy');

-- Only this file's jobs are waiting (earlier local tests may leave jobs behind; rolled back).
update intel.classification_jobs set status = 'done', outcome = 'superseded', lease_token = null, leased_until = null, finished_at = now()
where status in ('queued', 'failed', 'running');

-- ===========================================================================
-- 1. Every refusal, through the gate and through the claim.
do $$
begin
  perform pg_temp.switch('content_classification', false);
  update intel.settings set provider = 'stub', model = 'stub-keyword-v1', daily_cap_usd = null, monthly_cap_usd = null,
         price_input_per_mtok_usd = 0, price_output_per_mtok_usd = 0, shadow_mode = true where id;
  if pg_temp.state() <> 'off' or pg_temp.claim_state() <> 'off' then
    raise exception 'FAIL: fail closed: classification switched off was not refused (%)', intel.gate(0);
  end if;
  perform pg_temp.switch('content_classification', true);
  if pg_temp.state() <> 'caps_not_set' or pg_temp.claim_state() <> 'caps_not_set' then
    raise exception 'FAIL: fail closed: caps unset were not refused, even for the stand-in (%)', intel.gate(0);
  end if;
  update intel.settings set daily_cap_usd = 1 where id;
  if pg_temp.state() <> 'caps_not_set' then
    raise exception 'FAIL: fail closed: a monthly cap unset was not refused';
  end if;
  update intel.settings set daily_cap_usd = null, monthly_cap_usd = 20 where id;
  if pg_temp.state() <> 'caps_not_set' then
    raise exception 'FAIL: fail closed: a daily cap unset was not refused';
  end if;
  update intel.settings set daily_cap_usd = 0, monthly_cap_usd = 0 where id;
  if pg_temp.state() <> 'monthly_cap_reached' or pg_temp.claim_state() <> 'monthly_cap_reached' then
    raise exception 'FAIL: fail closed: zero caps were not refused (%)', intel.gate(0);
  end if;
  update intel.settings set daily_cap_usd = 0, monthly_cap_usd = 20 + pg_temp.month() / 1000000.0 where id;
  if pg_temp.state() <> 'daily_cap_reached' or pg_temp.claim_state() <> 'daily_cap_reached' then
    raise exception 'FAIL: fail closed: a zero daily cap was not refused (%)', intel.gate(0);
  end if;
  begin
    update intel.settings set daily_cap_usd = -1 where id;
    raise exception 'FAIL: fail closed: a negative cap was accepted';
  exception when check_violation then null;
  end;
  begin
    update intel.settings set price_input_per_mtok_usd = -0.1 where id;
    raise exception 'FAIL: fail closed: a negative price was accepted';
  exception when check_violation then null;
  end;

  -- Caps with room: $3 a day and $20 a month above what is already there (the planning values; unapproved).
  perform pg_temp.caps(3000000, 20000000);
  if pg_temp.state() <> 'ok' then
    raise exception 'FAIL: fail closed: the stand-in with caps was refused (%)', intel.gate(0);
  end if;

  -- An external provider: its switch, shadow mode and its prices, each refused on its own.
  update intel.settings set provider = 'anthropic', model = 'claude-haiku-5-5' where id;
  if pg_temp.state() <> 'real_provider_off' or pg_temp.claim_state() <> 'real_provider_off' then
    raise exception 'FAIL: fail closed: an external provider passed with its switch off (%)', intel.gate(0);
  end if;
  perform pg_temp.switch('classification_real_provider', true);
  update intel.settings set shadow_mode = false where id;
  if pg_temp.state() <> 'shadow_required' or pg_temp.claim_state() <> 'shadow_required' then
    raise exception 'FAIL: fail closed: an external provider passed outside shadow mode (%)', intel.gate(0);
  end if;
  update intel.settings set shadow_mode = true where id;
  if pg_temp.state() <> 'prices_not_set' or pg_temp.claim_state() <> 'prices_not_set' then
    raise exception 'FAIL: fail closed: an external provider passed with no prices (%)', intel.gate(0);
  end if;
  update intel.settings set price_input_per_mtok_usd = 0.1 where id;
  if pg_temp.state() <> 'prices_not_set' then
    raise exception 'FAIL: fail closed: an external provider passed with no output price';
  end if;
  update intel.settings set price_input_per_mtok_usd = 0, price_output_per_mtok_usd = 0.5 where id;
  if pg_temp.state() <> 'prices_not_set' then
    raise exception 'FAIL: fail closed: an external provider passed with no input price';
  end if;
  update intel.settings set price_input_per_mtok_usd = 0.1 where id;
  if pg_temp.state() <> 'ok' or pg_temp.claim_state() <> 'ok' then
    raise exception 'FAIL: fail closed: an external provider with every condition met was refused (%)', intel.gate(0);
  end if;
  -- The real provider switch off again stops it at once.
  perform pg_temp.switch('classification_real_provider', false);
  if pg_temp.state() <> 'real_provider_off' then
    raise exception 'FAIL: fail closed: turning the real provider switch off did not stop the gate';
  end if;
  perform pg_temp.switch('classification_real_provider', true);

  -- The caps against recorded spend and the estimate of the next call.
  insert into intel.spend_ledger (job_id, provider, model, input_tokens, output_tokens, cost_micro_usd)
  values (null, 'anthropic', 'claude-haiku-5-5', 1000, 100, 2500000);
  if pg_temp.state() <> 'ok' or pg_temp.state(500000) <> 'ok' then
    raise exception 'FAIL: fail closed: spend within the daily cap was refused (%)', intel.gate(500000);
  end if;
  if pg_temp.state(500001) <> 'daily_cap_reached' then
    raise exception 'FAIL: fail closed: a call whose estimate would pass the daily cap was allowed (%)', intel.gate(500001);
  end if;
  insert into intel.spend_ledger (job_id, provider, model, input_tokens, output_tokens, cost_micro_usd)
  values (null, 'anthropic', 'claude-haiku-5-5', 1000, 100, 500000);
  if pg_temp.state() <> 'daily_cap_reached' or pg_temp.claim_state() <> 'daily_cap_reached' then
    raise exception 'FAIL: fail closed: spend at the daily cap was not refused (%)', intel.gate(0);
  end if;
  -- The month: a monthly cap equal to what is spent stops it even with a daily cap left.
  update intel.settings set daily_cap_usd = (pg_temp.today() + 1000000) / 1000000.0, monthly_cap_usd = (pg_temp.month() + 1000000) / 1000000.0 where id;
  if pg_temp.state() <> 'ok' or pg_temp.state(1000001) <> 'monthly_cap_reached' then
    raise exception 'FAIL: fail closed: the monthly cap did not bind the estimate (%)', intel.gate(1000001);
  end if;
  update intel.settings set monthly_cap_usd = pg_temp.month() / 1000000.0, daily_cap_usd = least(daily_cap_usd, pg_temp.month() / 1000000.0) where id;
  if pg_temp.state() <> 'monthly_cap_reached' or pg_temp.claim_state() <> 'monthly_cap_reached' then
    raise exception 'FAIL: fail closed: spend at the monthly cap was not refused (%)', intel.gate(0);
  end if;
  raise notice 'PASS: fail closed: the gate and the claim refuse classification off, caps unset or zero, the real provider switch off, shadow mode off, an external provider with no prices, and the daily or monthly cap (spent or about to be by the next estimate)';
end $$;

-- ===========================================================================
-- 2. Spend on every outcome; the dead letter after max_attempts.
select pg_temp.caps(3000000, 20000000);
update intel.settings set max_attempts = 2 where id;
insert into social.posts (id, author_id, body) values (pg_temp.u('0a01'), pg_temp.u('5002'), 'How I set a monthly budget and stuck to it');
insert into social.posts (id, author_id, body) values (pg_temp.u('0a02'), pg_temp.u('5002'), 'Budget check-in: three months of tracking every spend');
set constraints all immediate;
set constraints all deferred;
create temp table c1 as select pg_temp.svc('select public.svc_classify_claim(10)') as data;
grant all on c1 to service_role;
do $$
declare
  c jsonb := (select data from c1);
  j jsonb;
  k jsonb;
  before bigint := (select count(*) from intel.spend_ledger);
  r text;
  usage jsonb := '{"input_tokens": 3100, "output_tokens": 150, "cost_micro_usd": 425}';
  base jsonb;
begin
  if c ->> 'state' <> 'ok' or jsonb_array_length(c -> 'jobs') <> 2 then
    raise exception 'FAIL: fail closed: the claim did not lease the two posts: %', c;
  end if;
  j := c -> 'jobs' -> 0;
  k := c -> 'jobs' -> 1;
  base := jsonb_build_object('content_hash', j ->> 'content_hash', 'taxonomy_version', j ->> 'taxonomy_version', 'provider', 'anthropic', 'model', 'claude-haiku-5-5');
  -- A lost lease (a stale run): nothing stored, the spend still counted.
  r := pg_temp.svc(format('select to_jsonb(public.svc_classify_complete(%s, %L, %L::jsonb))', j ->> 'id', gen_random_uuid(),
         (base || jsonb_build_object('outcome', 'retry', 'error', 'timeout', 'usage', usage))::text)) #>> '{}';
  if r <> 'lease_lost' or (select count(*) from intel.spend_ledger) <> before + 1 then
    raise exception 'FAIL: fail closed: a lost lease lost its spend (%)', r;
  end if;
  -- A provider error: retried after the backoff, the spend counted.
  r := pg_temp.svc(format('select to_jsonb(public.svc_classify_complete(%s, %L, %L::jsonb))', j ->> 'id', j ->> 'lease',
         (base || jsonb_build_object('outcome', 'retry', 'error', 'provider_error', 'usage', usage))::text)) #>> '{}';
  if r <> 'retry' or (select count(*) from intel.spend_ledger) <> before + 2
     or (select status from intel.classification_jobs where id = (j ->> 'id')::bigint) <> 'failed'
     or (select next_attempt_at from intel.classification_jobs where id = (j ->> 'id')::bigint) <= now() then
    raise exception 'FAIL: fail closed: a provider error was not queued for retry with its spend (%)', r;
  end if;
  -- A schema failure after the retry: unclassified, no label, the spend counted.
  r := pg_temp.svc(format('select to_jsonb(public.svc_classify_complete(%s, %L, %L::jsonb))', k ->> 'id', k ->> 'lease',
         (jsonb_build_object('content_hash', k ->> 'content_hash', 'taxonomy_version', k ->> 'taxonomy_version', 'provider', 'anthropic',
                             'model', 'claude-haiku-5-5', 'outcome', 'unclassified', 'error', 'not_json', 'reasons', '["not_json"]'::jsonb,
                             'usage', usage))::text)) #>> '{}';
  if r <> 'stored' or (select count(*) from intel.spend_ledger) <> before + 3
     or exists (select 1 from intel.post_labels where post_id = pg_temp.u('0a02')) then
    raise exception 'FAIL: fail closed: a schema failure was not stored unclassified with its spend (%)', r;
  end if;
  -- Second attempt fails too: max_attempts (2) reached, the dead letter, the spend counted.
  update intel.classification_jobs set next_attempt_at = now() where id = (j ->> 'id')::bigint;
  create temp table c2 as select pg_temp.svc('select public.svc_classify_claim(10)') as data;
  j := (select data -> 'jobs' -> 0 from c2);
  if (j ->> 'attempts')::integer <> 2 then
    raise exception 'FAIL: fail closed: the retried job was not claimed for its second attempt: %', (select data from c2);
  end if;
  r := pg_temp.svc(format('select to_jsonb(public.svc_classify_complete(%s, %L, %L::jsonb))', j ->> 'id', j ->> 'lease',
         (base || jsonb_build_object('outcome', 'retry', 'error', 'timeout', 'usage', usage))::text)) #>> '{}';
  if r <> 'dead' or (select count(*) from intel.spend_ledger) <> before + 4
     or (select status || ':' || last_error from intel.classification_jobs where id = (j ->> 'id')::bigint) <> 'dead:timeout' then
    raise exception 'FAIL: fail closed: a job out of attempts did not go to the dead letter with its spend (%)', r;
  end if;
  -- Dead is final: nothing more is claimed for it.
  if jsonb_array_length(pg_temp.svc('select public.svc_classify_claim(10)') -> 'jobs') <> 0 then
    raise exception 'FAIL: fail closed: a dead job was claimed again';
  end if;
  if (select sum(cost_micro_usd) from (select cost_micro_usd from intel.spend_ledger order by id desc limit 4) x) <> 4 * 425 then
    raise exception 'FAIL: fail closed: the recorded spend does not add up';
  end if;
  raise notice 'PASS: fail closed: spend is recorded for a lost lease, a retry, an unclassified schema failure and the dead letter; a job out of attempts is dead and never claimed again';
end $$;

-- ===========================================================================
-- 3. Shadow mode: accepted labels stay out of Discover.
insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, confidence, source, review_state, taxonomy_version, model, prompt_version)
values (pg_temp.u('0a01'), repeat('b', 64), 'topic', 'top.budgeting', 'explicit', 0.95, 'ai', 'accepted', 'fc-1', 'claude-haiku-5-5', 'p1'),
       (pg_temp.u('0a01'), repeat('b', 64), 'perspective', 'per.personal_experience', 'explicit', 0.95, 'ai', 'accepted', 'fc-1', 'claude-haiku-5-5', 'p1');
do $$
declare
  v bigint := taxonomy.active_version();
begin
  update intel.settings set shadow_mode = true where id;
  if (select count(*) from discover.post_labels(array[pg_temp.u('0a01')], v)) <> 0 then
    raise exception 'FAIL: fail closed: Discover read accepted labels while shadow mode is on';
  end if;
  update intel.settings set shadow_mode = false where id;
  -- Not vacuous: with shadow mode off (and the switch on) the same reader sees both labels ...
  if (select count(*) from discover.post_labels(array[pg_temp.u('0a01')], v)) <> 2 then
    raise exception 'FAIL: fail closed: the Discover reader did not see accepted labels with shadow mode off';
  end if;
  -- ... and with an external provider the gate refuses to classify anything more while shadow mode is off.
  if pg_temp.state() <> 'shadow_required' then
    raise exception 'FAIL: fail closed: an external provider kept classifying with shadow mode off';
  end if;
  perform pg_temp.switch('content_classification', false);
  if (select count(*) from discover.post_labels(array[pg_temp.u('0a01')], v)) <> 0 then
    raise exception 'FAIL: fail closed: Discover read labels while classification is switched off';
  end if;
  raise notice 'PASS: fail closed: shadow mode (and the classification switch) keep accepted labels from Discover; with an external provider, turning shadow mode off stops classification';
end $$;

rollback;
