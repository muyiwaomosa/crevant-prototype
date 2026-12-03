-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 round 2, stream A2,
-- migration 20270108000000: P18, the creator's opt-in to the use of their
-- observed creator summary. One transaction, rolled back.
--
-- Proves: while observed_summary_consent is off nobody opts in, the summary
-- says pending_p18 and the recommendation signal is false; once on, an opt-in
-- names its wording version and is recorded with the time; the signal is true
-- only for that creator and only while every switch is on; a withdrawal
-- always works (switch off too), is recorded, reaches the deletion register
-- and turns the signal off; the history is the creator's own (access copy),
-- append-only and goes with the account; the restore step withdraws again;
-- the observed summary stays the creator's and the founder's only, opted in
-- or not, and still withholds high-sensitivity topics while each post's
-- labels, sensitive ones included, stay reviewable by the creator; members
-- cannot call the signal.
--
--   F = ...05450001 founder   C = 0002 creator   O = 0003 another member
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000545' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.call(p_who text, p_sql text) returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_who), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    execute p_sql into v;
  exception when others then
    v := to_jsonb('ERROR: ' || sqlerrm);
  end;
  reset role;
  return v;
end;
$$;
create function pg_temp.switch(f text, on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_ where feature = f;
$$;
create function pg_temp.opt(p_who text, p_scope text, p_in boolean, p_text text) returns jsonb language sql as $$
  select pg_temp.call(p_who, format('select public.app_set_observed_summary_consent(%L, %L, %L)', p_scope, p_in, p_text));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'signal-' || n || '@example.test', now(), '{}' from unnest(array['0001', '0002', '0003']) n;
reset role;
update public.profiles p set username = 'signal_' || n, display_name = 'Signal ' || n from unnest(array['0001', '0002', '0003']) n where p.id = pg_temp.u(n);
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'signal-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'signal-test') from unnest(array['0002', '0003']) n;
select taxonomy.activate_version(taxonomy.load_version($j${
  "release": "signal-1",
  "nodes": [
    {"id": "int.stories", "kind": "interest", "label": "Stories"},
    {"id": "int.faith", "kind": "interest", "label": "Faith"},
    {"id": "top.celebrations", "kind": "topic", "parent": "int.stories", "label": "Celebrations"},
    {"id": "top.faith_spirituality", "kind": "topic", "parent": "int.faith", "label": "Faith", "sensitivity": "high"},
    {"id": "pur.express", "kind": "purpose", "label": "Express"}
  ]}$j$, 'test', 'signal test taxonomy'), 'test', 'signal test taxonomy');
insert into social.posts (id, author_id, body) values (pg_temp.u('0a01'), pg_temp.u('0002'), 'A party'), (pg_temp.u('0a02'), pg_temp.u('0002'), 'A prayer');
insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, confidence, source, review_state, taxonomy_version)
select pg_temp.u(p), intel.content_hash(intel.classifier_input(pg_temp.u(p))), f, n, 'explicit', 0.9, 'ai', 'accepted', 'signal-1'
from (values ('0a01', 'topic', 'top.celebrations'), ('0a01', 'purpose', 'pur.express'), ('0a02', 'topic', 'top.faith_spirituality')) v(p, f, n);
select pg_temp.switch('content_classification', true);
select pg_temp.switch('creator_profiles', true);

\o
-- ===========================================================================
-- 1. The switch is off: pending, nothing stored, the signal false.
do $$
declare
  v jsonb;
begin
  if (select enabled from ops.feature_switches where feature = 'observed_summary_consent') is distinct from false then
    raise exception 'FAIL: P18: observed_summary_consent is not created off';
  end if;
  v := pg_temp.call('0002', 'select public.app_my_observed_summary_consent()');
  if (v ->> 'available')::boolean or (v ->> 'recommendation_signal')::boolean or v -> 'history' <> '[]' then
    raise exception 'FAIL: P18: the own read is not empty and unavailable while the switch is off: %', v;
  end if;
  if pg_temp.opt('0002', 'recommendation_signal', true, 'observed-signal-v1') #>> '{}' !~ 'observed_summary_unavailable' then
    raise exception 'FAIL: P18: an opt-in was stored while the switch is off';
  end if;
  if jsonb_typeof(pg_temp.opt('0002', 'recommendation_signal', false, null)) <> 'object'
     or exists (select 1 from signals.observed_summary_consents) then
    raise exception 'FAIL: P18: a withdrawal with nothing to withdraw failed or stored a row';
  end if;
  v := pg_temp.call('0002', 'select public.app_observed_creator_profile()');
  if v ->> 'opt_in' <> 'pending_p18' or v -> 'consent' <> 'null'::jsonb or not (v ->> 'available')::boolean then
    raise exception 'FAIL: P18: the observed summary is not pending while the switch is off: %', v;
  end if;
  if signals.observed_summary_allowed(pg_temp.u('0002')) or signals.observed_summary_allowed(null) then
    raise exception 'FAIL: P18: the recommendation signal is true while the switch is off';
  end if;
  raise notice 'PASS: P18: while observed_summary_consent is off (created off) nobody opts in (observed_summary_unavailable), withdrawing is harmless, the summary says pending_p18 and the signal is false';
end $$;

-- ===========================================================================
-- 2. Opting in.
do $$
declare
  v jsonb;
begin
  perform pg_temp.switch('observed_summary_consent', true);
  if pg_temp.opt('0002', 'recommendation_signal', true, null) #>> '{}' !~ 'invalid_request'
     or pg_temp.opt('0002', 'recommendation_signal', true, 'No wording') #>> '{}' !~ 'invalid_request'
     or pg_temp.opt('0002', 'ranking', true, 'observed-signal-v1') #>> '{}' !~ 'invalid_request'
     or pg_temp.opt('0002', 'recommendation_signal', null, null) #>> '{}' !~ 'invalid_request' then
    raise exception 'FAIL: P18: an opt-in without a wording version, an unknown scope or no decision was accepted';
  end if;
  if signals.observed_summary_allowed(pg_temp.u('0002')) then
    raise exception 'FAIL: P18: the signal is true before any opt-in';
  end if;
  v := pg_temp.opt('0002', 'recommendation_signal', true, 'observed-signal-v1');
  perform pg_temp.opt('0002', 'recommendation_signal', true, 'observed-signal-v2');
  if not (v ->> 'available')::boolean or not (v ->> 'recommendation_signal')::boolean or (v ->> 'public_display')::boolean
     or jsonb_array_length(v -> 'history') <> 1 or v -> 'history' -> 0 ->> 'consent_text_id' <> 'observed-signal-v1'
     or v -> 'history' -> 0 ->> 'recorded_at' is null or v -> 'history' -> 0 ->> 'source' <> 'member'
     or (select count(*) from signals.observed_summary_consents) <> 1 then
    raise exception 'FAIL: P18: the opt-in was not recorded once with its wording and time: %', v;
  end if;
  if not signals.observed_summary_allowed(pg_temp.u('0002')) or signals.observed_summary_allowed(pg_temp.u('0003')) then
    raise exception 'FAIL: P18: the signal is not true for the creator who opted in only';
  end if;
  foreach v in array array['"content_classification"', '"creator_profiles"', '"observed_summary_consent"']::jsonb[] loop
    perform pg_temp.switch(v #>> '{}', false);
    if signals.observed_summary_allowed(pg_temp.u('0002')) then
      raise exception 'FAIL: P18: the signal is true while % is off', v;
    end if;
    perform pg_temp.switch(v #>> '{}', true);
  end loop;
  v := pg_temp.call('0002', 'select public.app_observed_creator_profile()');
  if v ->> 'opt_in' <> 'opted_in' or not (v -> 'consent' ->> 'recommendation_signal')::boolean or (v -> 'consent' ->> 'public_display')::boolean then
    raise exception 'FAIL: P18: the observed summary does not report the opt-in: %', v;
  end if;
  v := pg_temp.call('0003', 'select public.app_my_observed_summary_consent()');
  if (v ->> 'recommendation_signal')::boolean or v -> 'history' <> '[]'
     or pg_temp.call('0003', 'select public.app_observed_creator_profile()') ->> 'opt_in' <> 'not_opted_in' then
    raise exception 'FAIL: P18: another member sees the creator''s decision, or is opted in';
  end if;
  raise notice 'PASS: P18: an opt-in names its wording version and is recorded once with the time; the signal is true for that creator only and only while observed_summary_consent, content_classification and creator_profiles are on; the summary reports opted_in; others see only their own (none)';
end $$;

-- ===========================================================================
-- 3. Who reads what: the summary stays own or founder only, opted in or not.
do $$
declare
  me jsonb := pg_temp.call('0002', 'select public.app_observed_creator_profile()');
begin
  if pg_temp.call('0003', format('select public.app_observed_creator_profile(%L)', pg_temp.u('0002'))) #>> '{}' !~ 'not_founder'
     or pg_temp.call('0001', format('select public.app_observed_creator_profile(%L)', pg_temp.u('0002'))) ->> 'opt_in' <> 'opted_in' then
    raise exception 'FAIL: P18: another member reads the opted-in summary, or the founder does not';
  end if;
  if pg_temp.call('0003', format('select to_jsonb(signals.observed_summary_allowed(%L))', pg_temp.u('0002'))) #>> '{}' !~ 'permission denied'
     or pg_temp.call('0003', 'select to_jsonb(count(*)) from signals.observed_summary_consents') #>> '{}' !~ 'permission denied' then
    raise exception 'FAIL: P18: a member reads the signal or the history directly';
  end if;
  -- Sensitive topics: never in the creator-level summary; each own post's labels stay reviewable.
  if me::text ~ 'faith' or (me ->> 'withheld_sensitive_topics')::integer <> 1 or me ->> 'sensitive_labels_reviewable' <> 'per_post'
     or (select string_agg(x ->> 'node_id', ',') from jsonb_array_elements(pg_temp.call('0002', format('select public.app_my_post_labels(%L)', pg_temp.u('0a02')))) x)
        <> 'top.faith_spirituality' then
    raise exception 'FAIL: P18: the summary shows a high-sensitivity topic, or the creator cannot review that post''s label: %', me;
  end if;
  raise notice 'PASS: P18: the observed summary stays the creator''s and the founder''s only, opted in or not; members call neither the signal nor the history; high-sensitivity topics stay out of the creator-level summary (counted) while the creator reviews each own post''s labels, sensitive ones included';
end $$;

-- ===========================================================================
-- 3b. Integration 2: the most protective tier where classifications overlap. A post that also carries a
-- high-sensitivity label does not count toward a standard topic in the creator-level summary.
savepoint protective_tier;
insert into social.posts (id, author_id, body) values (pg_temp.u('0a03'), pg_temp.u('0002'), 'A party and a prayer');
insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, confidence, source, review_state, taxonomy_version)
select pg_temp.u('0a03'), intel.content_hash(intel.classifier_input(pg_temp.u('0a03'))), 'topic', n, 'explicit', 0.9, 'ai', 'accepted', 'signal-1'
from unnest(array['top.celebrations', 'top.faith_spirituality']) n;
do $$
declare
  me jsonb := pg_temp.call('0002', 'select public.app_observed_creator_profile()');
  t jsonb := (select x from jsonb_array_elements(me -> 'topics') x where x ->> 'id' = 'top.celebrations');
begin
  if t is null or (t ->> 'posts')::integer <> 1 or t ->> 'sensitivity' <> 'standard' or me::text ~ 'faith'
     or (me ->> 'withheld_sensitive_topics')::integer <> 1 then
    raise exception 'FAIL: P18: a topic was counted on a post whose most protective tier is high: %', me;
  end if;
  raise notice 'PASS: integration 2: the observed summary applies each post''s most protective tier (a standard topic on a post that also carries a high-sensitivity label is not counted; the sensitive topic stays withheld)';
end $$;
rollback to savepoint protective_tier;

-- ===========================================================================
-- 4. Withdrawing, the history, the restore step, account deletion.
do $$
declare
  v jsonb;
  r jsonb;
begin
  perform pg_temp.switch('observed_summary_consent', false);
  v := pg_temp.opt('0002', 'recommendation_signal', false, null);
  if (v ->> 'recommendation_signal')::boolean or jsonb_array_length(v -> 'history') <> 2 or v -> 'history' -> 1 ->> 'action' <> 'withdraw'
     or signals.observed_summary_allowed(pg_temp.u('0002'))
     or not exists (select 1 from ops.deletion_register where kind = 'creator_signals' and target_id = pg_temp.u('0002') and event = 'changed') then
    raise exception 'FAIL: P18: a withdrawal while the switch is off was not recorded, registered or effective: %', v;
  end if;
  perform pg_temp.switch('observed_summary_consent', true);
  begin
    update signals.observed_summary_consents set action = 'opt_in', consent_text_id = 'observed-signal-v1' where user_id = pg_temp.u('0002');
    raise exception 'FAIL: P18: the history was changed';
  exception when raise_exception then
    if sqlerrm !~ 'append-only' then raise; end if;
  end;
  begin
    delete from signals.observed_summary_consents where user_id = pg_temp.u('0002');
    raise exception 'FAIL: P18: the history was deleted while the account exists';
  exception when raise_exception then
    if sqlerrm !~ 'append-only' then raise; end if;
  end;
  -- A restore from before the withdrawal brings the opt-in back; the restore step withdraws again.
  insert into signals.observed_summary_consents (user_id, scope, action, consent_text_id) values (pg_temp.u('0002'), 'recommendation_signal', 'opt_in', 'observed-signal-v1');
  r := ops.reapply_creator_signal_withdrawals(
         (select jsonb_agg(jsonb_build_object('kind', kind, 'change', event, 'target_id', target_id, 'occurred_at', now() + interval '1 second'))
          from ops.deletion_register where kind = 'creator_signals'), now());
  if (r ->> 'withdrawals_recorded')::integer <> 1 or signals.observed_summary_allowed(pg_temp.u('0002'))
     or (select source from signals.observed_summary_consents where user_id = pg_temp.u('0002') order by id desc limit 1) <> 'restore'
     or (ops.reapply_creator_signal_withdrawals('[]'::jsonb, now()) ->> 'withdrawals_recorded')::integer <> 0 then
    raise exception 'FAIL: P18: the restore step did not withdraw the restored opt-in (%)', r;
  end if;
  -- Account deletion takes the history with it.
  perform pg_temp.opt('0002', 'public_display', true, 'observed-display-v1');
  delete from auth.users where id = pg_temp.u('0002');
  if exists (select 1 from signals.observed_summary_consents where user_id = pg_temp.u('0002')) then
    raise exception 'FAIL: P18: the history outlived the account';
  end if;
  raise notice 'PASS: P18: withdrawing always works (switch off too), is recorded after the opt-in, reaches the deletion register and turns the signal off; the history is append-only while the account exists; the restore step withdraws a restored opt-in again (source restore); account deletion removes the history';
end $$;

rollback;
