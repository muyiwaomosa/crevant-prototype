-- TEST ONLY (throwaway databases). SP-PRODUCT-005 Staging review data: no invitation email for a review application
-- (20270130400000). One transaction, rolled back. With one genuine and one registered review application, both
-- shortlisted, proves:
--   * a wave takes the genuine application and refuses the review one ('review_entry'), through the founder's own
--     wave action and directly;
--   * an invitation row for the review application is refused ('review_entry'), whatever writes it;
--   * svc_invitation_create answers {"status": "review_entry"} for it and creates nothing;
--   * svc_waitlist_bridge_pending hands the bridge the genuine application (approved, once its wave is confirmed;
--     declined) and never the review one; svc_invitation_retry_list never lists a review invitation;
--   * no client role can run the guard function.
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: sp005 review email guard: %', what; end if;
end $$;
create function pg_temp.refusal(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end $$;

-- Two applications through the bridge's own import: G (genuine), R (registered as review data).
select public.svc_waitlist_import(pg_catalog.jsonb_build_array(
  pg_catalog.jsonb_build_object('waitlist_id', '00000000-0000-4000-8000-0000d9970001', 'email', 'guard-genuine@example.test',
    'joined_at', now() - interval '2 days', 'verified_at', now() - interval '2 days', 'consent_version', 'waitlist-v1', 'consented_at', now() - interval '2 days',
    'groups', '["supporter"]'::jsonb, 'source', 'test'),
  pg_catalog.jsonb_build_object('waitlist_id', '00000000-0000-4000-8000-0000d9970002', 'email', 'guard-review@sp005-review.invalid',
    'joined_at', now() - interval '2 days', 'verified_at', now() - interval '2 days', 'consent_version', 'waitlist-v1', 'consented_at', now() - interval '2 days',
    'groups', '["supporter"]'::jsonb, 'source', 'sp005-review')));
insert into ops.review_waitlist_entries (entry_id, label, created_by, reason)
values ('00000000-0000-4000-8000-0000d9970002', 'review-guard', 'local-test', 'email guard test application');
select pg_temp.ok((select count(*) = 2 from ops.waitlist_review where waitlist_id in ('00000000-0000-4000-8000-0000d9970001', '00000000-0000-4000-8000-0000d9970002')), 'both imported');
update ops.waitlist_review set decision = 'approved', cohort = 'fan', decided_at = now()
where waitlist_id in ('00000000-0000-4000-8000-0000d9970001', '00000000-0000-4000-8000-0000d9970002');

-- 1. Waves: the genuine application joins; the review one is refused, by the founder's action and directly.
select ops.waitlist_wave_act('00000000-0000-4000-8000-0000d997000f', 'create', null, null, 5) as w \gset
select (:'w'::jsonb ->> 'wave_id') as wave \gset
select pg_temp.ok(pg_temp.refusal(format('select ops.waitlist_wave_act(%L, %L, %L, %L, null)', '00000000-0000-4000-8000-0000d997000f', 'add', :'wave',
  '{00000000-0000-4000-8000-0000d9970002}')) = 'review_entry', 'the founder''s wave action refuses a review application');
select pg_temp.ok(pg_temp.refusal(format('select ops.waitlist_wave_act(%L, %L, %L, %L, null)', '00000000-0000-4000-8000-0000d997000f', 'add', :'wave',
  '{00000000-0000-4000-8000-0000d9970001,00000000-0000-4000-8000-0000d9970002}')) = 'review_entry', 'a mixed selection is refused whole');
select pg_temp.ok(pg_temp.refusal(format('insert into ops.waitlist_wave_members (waitlist_id, wave_id, cohort) values (%L, %L, %L)',
  '00000000-0000-4000-8000-0000d9970002', :'wave', 'fan')) = 'review_entry', 'a direct wave member row for a review application is refused');
select ops.waitlist_wave_act('00000000-0000-4000-8000-0000d997000f', 'add', :'wave', '{00000000-0000-4000-8000-0000d9970001}', null);
select pg_temp.ok((select count(*) = 1 from ops.waitlist_wave_members where wave_id = :'wave'::uuid), 'the genuine application joined the wave');

-- 3. The bridge's lists: after the wave is confirmed, approved lists the genuine application only.
update ops.waitlist_waves set status = 'confirmed', confirmed_by = '00000000-0000-4000-8000-0000d997000f', confirmed_at = now() where id = :'wave'::uuid;
select pg_temp.ok((public.svc_waitlist_bridge_pending() -> 'approved') @> '["00000000-0000-4000-8000-0000d9970001"]'::jsonb, 'approved lists the genuine application');
select pg_temp.ok(not (public.svc_waitlist_bridge_pending()::text like '%00000000-0000-4000-8000-0000d9970002%'), 'no list names the review application');
update ops.waitlist_review set decision = 'declined', cohort = null where waitlist_id in ('00000000-0000-4000-8000-0000d9970002');
select pg_temp.ok(not (public.svc_waitlist_bridge_pending() -> 'declined') @> '["00000000-0000-4000-8000-0000d9970002"]'::jsonb, 'a declined review application is not handed to the bridge');
update ops.waitlist_review set decision = 'approved', cohort = 'fan' where waitlist_id in ('00000000-0000-4000-8000-0000d9970002');

-- 2 and 4. Invitations: create answers review_entry and writes nothing; a direct row is refused.
select pg_temp.ok(public.svc_invitation_create('00000000-0000-4000-8000-0000d9970002') ->> 'status' = 'review_entry', 'create answers review_entry');
select pg_temp.ok(not exists (select 1 from ops.invitations where waitlist_id = '00000000-0000-4000-8000-0000d9970002'), 'no invitation was created');
select pg_temp.ok(exists (select 1 from ops.waitlist_review where waitlist_id = '00000000-0000-4000-8000-0000d9970002'), 'the review copy is left as it was');
select pg_temp.ok(pg_temp.refusal(format('insert into ops.invitations (email, source, expires_at, waitlist_id, delivery_status) values (%L, %L, now() + interval %L, %L, %L)',
  'guard-review@sp005-review.invalid', 'waitlist', '14 days', '00000000-0000-4000-8000-0000d9970002', 'sending')) = 'review_entry', 'a direct invitation row is refused');
-- An invitation made before its application was registered (it cannot happen through the seed): never retried.
delete from ops.review_waitlist_entries where entry_id = '00000000-0000-4000-8000-0000d9970002';
select ops.create_invitation_link('waitlist-bridge', 'fan', 1, interval '14 days', null) as code \gset
insert into ops.invitations (email, source, expires_at, waitlist_id, link_id, cohort, delivery_status)
select 'guard-review@sp005-review.invalid', 'waitlist', now() + interval '14 days', '00000000-0000-4000-8000-0000d9970002', l.id, 'fan', 'failed'
from ops.registration_links l where l.code = :'code';
insert into ops.review_waitlist_entries (entry_id, label, created_by, reason)
values ('00000000-0000-4000-8000-0000d9970002', 'review-guard', 'local-test', 'email guard test application');
select pg_temp.ok(not (public.svc_invitation_retry_list()::text like '%guard-review@sp005-review.invalid%'), 'a review invitation is never retried');
select pg_temp.ok(not (public.svc_waitlist_bridge_pending() -> 'outcomes') @> '["00000000-0000-4000-8000-0000d9970002"]'::jsonb, 'nor its outcome handed to the bridge');

-- No client role runs the guard function or the retry filter.
select pg_temp.ok(not has_function_privilege(r, 'ops.review_entry_email_guard()', 'execute'), r || ' cannot run the guard')
from unnest(array['anon', 'authenticated', 'service_role']) r;
select pg_temp.ok(not has_function_privilege(r, 'ops.is_review_invitation(uuid)', 'execute'), r || ' cannot run the retry filter')
from unnest(array['anon', 'authenticated', 'service_role']) r;

rollback;
\o
\echo 'PASS: sp005 review email guard'
