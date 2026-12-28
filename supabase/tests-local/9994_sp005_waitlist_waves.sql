-- TEST ONLY (throwaway databases). SP-PRODUCT-005A (20270129700000): the explicit shortlist and controlled invitation
-- waves. Founder-only access, the size limit and its hard maximum, one wave per applicant and no double invitation,
-- the founder's confirmation (nothing is offered for sending without it), per-wave acceptance tracking, membership
-- following the review copy and the invitation, and the append-only history.
--
--   F = ...0e7f01 the founder   M = ...0e7f02 a member   A = an invitee who registers
-- Everything happens in one transaction that is rolled back.
\set ON_ERROR_STOP on

begin;
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000e7f01', 'wv-f@example.test', now(), '{}'),
  ('00000000-0000-4000-8000-0000000e7f02', 'wv-m@example.test', now(), '{}');
reset role;
update public.profiles p set username = 'wv_' || right(p.id::text, 1), display_name = 'Wv ' || right(p.id::text, 1)
where p.id in ('00000000-0000-4000-8000-0000000e7f01', '00000000-0000-4000-8000-0000000e7f02');
update ops.member_launch_settings set founder_user_id = '00000000-0000-4000-8000-0000000e7f01', external_access_approved = true where id;
select ops.grant_member_access('00000000-0000-4000-8000-0000000e7f01', 'founder', 'wv-test');
select ops.grant_member_access('00000000-0000-4000-8000-0000000e7f02', 'fan', 'wv-test');
update ops.registration_settings set paused = false where id;

create function pg_temp.expect_error(sql text, expected text, what text)
returns void language plpgsql as $$
declare got text;
begin
  begin execute sql; exception when others then got := sqlerrm; end;
  if got is null then raise exception 'FAIL: % succeeded, expected "%"', what, expected; end if;
  if got !~ expected then raise exception 'FAIL: % failed with "%", expected "%"', what, got, expected; end if;
end; $$;
grant execute on function pg_temp.expect_error(text, text, text) to authenticated, anon, service_role;
create function pg_temp.as_member(n text) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e7f0' || n || '","role":"authenticated"}', true) $$;
grant execute on function pg_temp.as_member(text) to authenticated;
create function pg_temp.w(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000000e7a0' || n)::uuid $$;
grant execute on function pg_temp.w(text) to service_role, authenticated, anon;
create function pg_temp.row(n text) returns jsonb language sql as $$
  select jsonb_build_object('waitlist_id', pg_temp.w(n), 'email', 'wv' || n || '@example.test',
    'joined_at', now() - interval '5 days', 'verified_at', now() - interval '4 days', 'consent_version', 'notice-2026-11',
    'consented_at', now() - interval '5 days', 'groups', '["supporter"]'::jsonb, 'intent', 'discover', 'platform', null,
    'audience_band', null, 'introduced_by_creator', false, 'source', 'site', 'creator_ref', null) $$;
grant execute on function pg_temp.row(text) to service_role;
-- The founder's wave action, as the founder.
create function pg_temp.wave(action text, wave uuid, ids uuid[], val integer) returns jsonb language sql as $$
  select public.app_founder_waitlist_wave(action, wave, ids, val) $$;
grant execute on function pg_temp.wave(text, uuid, uuid[], integer) to authenticated;

do $$
declare
  j jsonb;
  inv jsonb;
  w1 uuid;
  w2 uuid;
  w3 uuid;
  n integer;
  v_a uuid;
  p jsonb;
begin
  -- Nine verified applicants copied for review; two creators with an audience band (emerging and established).
  set local role service_role;
  j := public.svc_waitlist_import(jsonb_build_array(pg_temp.row('1'), pg_temp.row('2'), pg_temp.row('3'), pg_temp.row('4'),
                                                    pg_temp.row('5'), pg_temp.row('6'), pg_temp.row('7'), pg_temp.row('8'), pg_temp.row('9')));
  if (j ->> 'imported')::int <> 9 then raise exception 'FAIL: the applicants were not copied: %', j; end if;
  reset role;
  update ops.waitlist_review set participation = 'creating', audience_size = '1k_5k' where waitlist_id = pg_temp.w('1');
  update ops.waitlist_review set participation = 'creating', audience_size = '50k_100k' where waitlist_id = pg_temp.w('2');

  -- 1. Founder only: members are refused, visitors cannot call, nobody reaches the ops steps directly.
  perform pg_temp.as_member('2');
  set local role authenticated;
  perform pg_temp.expect_error('select public.app_founder_waitlist_waves()', 'not_founder', 'a member reading the waves');
  perform pg_temp.expect_error($q$select pg_temp.wave('create', null, null, 10)$q$, 'not_founder', 'a member creating a wave');
  perform pg_temp.expect_error($q$select ops.waitlist_wave_act('00000000-0000-4000-8000-0000000e7f02', 'create', null, null, 10)$q$, 'permission denied', 'a member reaching the wave step');
  perform pg_temp.expect_error('select ops.waitlist_waves_report()', 'permission denied', 'a member reaching the wave report');
  perform pg_temp.expect_error('select count(*) from ops.waitlist_waves', 'permission denied', 'a member reading the waves table');
  reset role;
  set local role anon;
  perform pg_temp.expect_error('select public.app_founder_waitlist_waves()', 'permission denied', 'a visitor reading the waves');
  perform pg_temp.expect_error($q$select public.app_founder_waitlist_wave('create', null, null, 10)$q$, 'permission denied', 'a visitor creating a wave');
  reset role;
  set local role service_role;
  perform pg_temp.expect_error($q$select public.app_founder_waitlist_wave('create', null, null, 10)$q$, 'not_founder|permission denied', 'the server key creating a wave');
  reset role;
  if (select count(*) from ops.waitlist_waves) <> 0 then raise exception 'FAIL: a refused call created a wave'; end if;

  -- 2. The founder shortlists (explicitly: approved into a cohort) and creates a wave within the hard maximum.
  perform pg_temp.as_member('1');
  set local role authenticated;
  perform public.app_founder_waitlist_decide(array[pg_temp.w('1'), pg_temp.w('2')], 'approved', 'creator');
  perform public.app_founder_waitlist_decide(array[pg_temp.w('3'), pg_temp.w('4'), pg_temp.w('5'), pg_temp.w('6'), pg_temp.w('7')], 'approved', 'fan');
  perform public.app_founder_waitlist_decide(array[pg_temp.w('8')], 'approved', 'tester');
  perform pg_temp.expect_error($q$select pg_temp.wave('create', null, null, 0)$q$, 'invalid_size', 'a wave of 0');
  perform pg_temp.expect_error($q$select pg_temp.wave('create', null, null, 51)$q$, 'invalid_size', 'a wave above the hard maximum');
  perform pg_temp.expect_error($q$select pg_temp.wave('create', null, null, null)$q$, 'invalid_size', 'a wave without a limit');
  perform pg_temp.expect_error($q$select pg_temp.wave('launch', null, null, 5)$q$, 'invalid_action', 'an unknown action');
  j := pg_temp.wave('create', null, null, 3);
  w1 := (j ->> 'wave_id')::uuid;
  if j ->> 'status' <> 'draft' or (j ->> 'number')::int <> 1 or (j ->> 'size_limit')::int <> 3 then raise exception 'FAIL: the wave was not created as a draft: %', j; end if;
  perform pg_temp.expect_error($q$select pg_temp.wave('create', null, null, 5)$q$, 'draft_exists', 'a second wave while one is assembled');

  -- 3. Only shortlisted applicants; the limit holds, all or nothing.
  perform pg_temp.expect_error(format($q$select pg_temp.wave('add', %L, array[pg_temp.w('9')], null)$q$, w1), 'not_shortlisted', 'adding an applicant under review');
  perform pg_temp.expect_error(format($q$select pg_temp.wave('add', %L, array[pg_temp.w('1'), pg_temp.w('2'), pg_temp.w('3'), pg_temp.w('4')], null)$q$, w1),
                               'wave_full', 'adding more than the limit');
  reset role;
  if (select count(*) from ops.waitlist_wave_members) <> 0 then raise exception 'FAIL: a refused addition placed someone'; end if;
  set local role authenticated;
  j := pg_temp.wave('add', w1, array[pg_temp.w('1'), pg_temp.w('2'), pg_temp.w('3'), pg_temp.w('3')], null);
  if (j ->> 'members')::int <> 3 or (j ->> 'changed')::int <> 3 then raise exception 'FAIL: the wave did not take three: %', j; end if;
  perform pg_temp.expect_error(format($q$select pg_temp.wave('add', %L, array[pg_temp.w('4')], null)$q$, w1), 'wave_full', 'adding to a full wave');
  perform pg_temp.expect_error(format($q$select pg_temp.wave('limit', %L, null, 2)$q$, w1), 'below_members', 'a limit below the members');
  perform pg_temp.expect_error(format($q$select pg_temp.wave('limit', %L, null, 51)$q$, w1), 'invalid_size', 'a limit above the hard maximum');
  j := pg_temp.wave('limit', w1, null, 4);
  j := pg_temp.wave('add', w1, array[pg_temp.w('4')], null);
  if (j ->> 'members')::int <> 4 then raise exception 'FAIL: the raised limit did not apply: %', j; end if;
  j := pg_temp.wave('remove', w1, array[pg_temp.w('4')], null);
  if (j ->> 'members')::int <> 3 or (j ->> 'changed')::int <> 1 then raise exception 'FAIL: removal did not apply: %', j; end if;

  -- The composition: two creators (one emerging, one established) and one member; ids only while under review.
  p := (public.app_founder_waitlist_waves() -> 'waves') -> 0;
  if p -> 'progress' ->> 'members' <> '3' or p -> 'progress' ->> 'creators' <> '2' or p -> 'progress' ->> 'emerging' <> '1'
     or p -> 'progress' ->> 'established' <> '1' or p -> 'progress' ->> 'members_cohort' <> '1' or p -> 'progress' ->> 'not_invited' <> '3'
     or jsonb_array_length(p -> 'member_ids') <> 3 or (public.app_founder_waitlist_waves() ->> 'hard_max')::int <> 50 then
    raise exception 'FAIL: the wave composition is wrong: %', p;
  end if;
  reset role;

  -- 4. Nothing is offered for sending before the founder confirms.
  set local role service_role;
  if public.svc_waitlist_bridge_pending() -> 'approved' <> '[]'::jsonb then raise exception 'FAIL: a draft wave or a bare shortlist was offered for sending'; end if;
  reset role;

  -- 5. Confirming: exactly the count the founder saw, and only while invitations may be sent.
  set local role authenticated;
  perform pg_temp.expect_error(format($q$select pg_temp.wave('confirm', %L, null, 4)$q$, w1), 'wave_changed', 'confirming a count the wave no longer has');
  perform pg_temp.expect_error(format($q$select pg_temp.wave('confirm', %L, null, null)$q$, w1), 'wave_changed', 'confirming without a count');
  reset role;
  update ops.member_launch_settings set external_access_approved = false where id;
  set local role authenticated;
  perform pg_temp.expect_error(format($q$select pg_temp.wave('confirm', %L, null, 3)$q$, w1), 'invitations_closed', 'confirming while invitations are closed');
  reset role;
  update ops.member_launch_settings set external_access_approved = true where id;
  set local role authenticated;
  j := pg_temp.wave('confirm', w1, null, 3);
  if j ->> 'status' <> 'confirmed' then raise exception 'FAIL: the wave was not confirmed: %', j; end if;
  perform pg_temp.expect_error(format($q$select pg_temp.wave('add', %L, array[pg_temp.w('4')], null)$q$, w1), 'wave_not_draft', 'adding to a confirmed wave');
  perform pg_temp.expect_error(format($q$select pg_temp.wave('cancel', %L, null, null)$q$, w1), 'wave_not_draft', 'cancelling a confirmed wave');
  perform pg_temp.expect_error(format($q$select pg_temp.wave('limit', %L, null, 10)$q$, w1), 'wave_not_draft', 'resizing a confirmed wave');
  perform pg_temp.expect_error($q$select pg_temp.wave('add', '00000000-0000-4000-8000-00000000dead', array[pg_temp.w('4')], null)$q$, 'wave_not_found', 'an unknown wave');
  reset role;
  if (select (confirmed_by, status) from ops.waitlist_waves where id = w1) is distinct from ('00000000-0000-4000-8000-0000000e7f01'::uuid, 'confirmed'::text)
     or (select confirmed_at from ops.waitlist_waves where id = w1) is null then
    raise exception 'FAIL: who confirmed the wave, and when, is not recorded';
  end if;
  -- A confirmed wave never changes and no wave is deleted, even by the table owner.
  perform pg_temp.expect_error(format($q$update ops.waitlist_waves set size_limit = 50 where id = %L$q$, w1), 'never changes', 'changing a confirmed wave');
  perform pg_temp.expect_error(format($q$update ops.waitlist_waves set status = 'draft', confirmed_at = null, confirmed_by = null where id = %L$q$, w1), 'never changes', 'reopening a confirmed wave');
  perform pg_temp.expect_error(format($q$delete from ops.waitlist_waves where id = %L$q$, w1), 'never deleted', 'deleting a wave');

  -- 6. The bridge is offered exactly the confirmed wave; a shortlisted applicant outside it is not.
  set local role service_role;
  j := public.svc_waitlist_bridge_pending() -> 'approved';
  if jsonb_array_length(j) <> 3 or not (j @> jsonb_build_array(pg_temp.w('1'), pg_temp.w('2'), pg_temp.w('3'))) or j @> jsonb_build_array(pg_temp.w('4')) then
    raise exception 'FAIL: the bridge was not offered exactly the confirmed wave: %', j;
  end if;
  -- The existing invitation creation, once each; never twice.
  inv := public.svc_invitation_create(pg_temp.w('1'));
  if inv ->> 'status' <> 'created' then raise exception 'FAIL: the wave member was not invited: %', inv; end if;
  perform public.svc_invitation_delivery((inv ->> 'invitation_id')::uuid, 'sent', 're_wv1', null);
  perform public.svc_invitation_delivery_event('re_wv1', 'email.delivered', now());
  perform pg_temp.expect_error($q$select public.svc_invitation_create(pg_temp.w('1'))$q$, 'not_approved', 'a second invitation');
  j := public.svc_invitation_create(pg_temp.w('2'));
  perform public.svc_invitation_delivery((j ->> 'invitation_id')::uuid, 'failed', null, 'provider_rejected');
  perform public.svc_invitation_create(pg_temp.w('3'));
  if public.svc_waitlist_bridge_pending() -> 'approved' <> '[]'::jsonb then raise exception 'FAIL: an invited applicant was offered again'; end if;
  reset role;

  -- 7. Acceptance tracking per wave: the invitee registers through the link.
  set local role supabase_auth_admin;
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
  values ('00000000-0000-4000-8000-0000000e7f0a', 'wv1@example.test', now(), '{}') returning id into v_a;
  reset role;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e7f0a","role":"authenticated"}', true);
  set local role authenticated;
  if public.app_claim_access(inv ->> 'code', true, 'adult-v1') <> 'active' then raise exception 'FAIL: the invitee could not register'; end if;
  reset role;
  perform pg_temp.as_member('1');
  set local role authenticated;
  p := (public.app_founder_waitlist_waves() -> 'waves') -> 0;
  if (p -> 'progress') <> '{"members": 3, "creators": 2, "emerging": 1, "established": 1, "members_cohort": 1, "testers": 0, "not_invited": 0, "invited": 3, "delivered": 1, "failed": 1, "expired": 0, "accepted": 1}'::jsonb
     or p -> 'member_ids' <> '[]'::jsonb then
    raise exception 'FAIL: the wave progress is wrong (or ids outlive the review copies): %', p;
  end if;

  -- 8. No double invitation: an invited applicant joins no other wave; one wave per applicant.
  j := pg_temp.wave('create', null, null, 50);
  w2 := (j ->> 'wave_id')::uuid;
  if (j ->> 'number')::int <> 2 then raise exception 'FAIL: the second wave is not number 2: %', j; end if;
  perform pg_temp.expect_error(format($q$select pg_temp.wave('add', %L, array[pg_temp.w('1')], null)$q$, w2), 'not_shortlisted', 'adding an invited applicant to another wave');
  reset role;
  -- (an applicant placed in a wave by hand can't be placed in a second one either)
  perform pg_temp.expect_error(format($q$insert into ops.waitlist_wave_members (waitlist_id, wave_id, cohort) values (%L, %L, 'fan')$q$, pg_temp.w('3'), w2),
                               'duplicate key', 'one applicant in two waves');
  set local role authenticated;

  -- 9. Membership follows the copy: no longer shortlisted, or deleted on request, the applicant leaves the draft.
  j := pg_temp.wave('add', w2, array[pg_temp.w('4'), pg_temp.w('5'), pg_temp.w('6'), pg_temp.w('8')], null);
  if (j ->> 'members')::int <> 4 then raise exception 'FAIL: the second wave did not take four: %', j; end if;
  perform public.app_founder_waitlist_decide(array[pg_temp.w('4')], 'pending', null);
  perform public.app_founder_waitlist_forget(pg_temp.w('5'));
  perform public.app_founder_waitlist_decide(array[pg_temp.w('8')], 'approved', 'creator');
  reset role;
  if (select array_agg(waitlist_id order by waitlist_id) from ops.waitlist_wave_members where wave_id = w2) <> array[pg_temp.w('6'), pg_temp.w('8')]
     or (select cohort from ops.waitlist_wave_members where waitlist_id = pg_temp.w('8')) <> 'creator' then
    raise exception 'FAIL: the wave did not follow the decisions and the deletion request';
  end if;
  -- An expired copy leaves too.
  update ops.waitlist_review set expires_at = now() - interval '1 second', imported_at = now() - interval '1 day' where waitlist_id = pg_temp.w('6');
  perform pg_temp.as_member('1');
  set local role authenticated;
  perform public.app_founder_waitlist_waves();
  reset role;
  if exists (select 1 from ops.waitlist_wave_members where waitlist_id = pg_temp.w('6')) then raise exception 'FAIL: an expired copy stayed in the wave'; end if;

  -- 10. A withdrawal removes an open invitation and the wave keeps no trace of that applicant; the accepted one stays.
  set local role service_role;
  perform public.svc_waitlist_withdraw(jsonb_build_array(jsonb_build_object('waitlist_id', pg_temp.w('3'), 'withdrawn_at', now())));
  reset role;
  if exists (select 1 from ops.waitlist_wave_members where waitlist_id = pg_temp.w('3'))
     or not exists (select 1 from ops.waitlist_wave_members where waitlist_id = pg_temp.w('1')) then
    raise exception 'FAIL: the wave did not follow the withdrawal, or lost the accepted invitee';
  end if;

  -- 11. Cancelling a draft returns its members to the shortlist; they can join the next wave.
  perform pg_temp.as_member('1');
  set local role authenticated;
  j := pg_temp.wave('cancel', w2, null, null);
  if j ->> 'status' <> 'cancelled' or (j ->> 'members')::int <> 0 then raise exception 'FAIL: the wave was not cancelled: %', j; end if;
  perform pg_temp.expect_error(format($q$select pg_temp.wave('confirm', %L, null, 0)$q$, w2), 'wave_not_draft', 'confirming a cancelled wave');
  j := pg_temp.wave('create', null, null, 2);
  w3 := (j ->> 'wave_id')::uuid;
  j := pg_temp.wave('add', w3, array[pg_temp.w('8')], null);
  perform pg_temp.expect_error(format($q$select pg_temp.wave('confirm', %L, null, 0)$q$, w3), 'wave_changed', 'confirming zero');
  j := pg_temp.wave('remove', w3, array[pg_temp.w('8')], null);
  perform pg_temp.expect_error(format($q$select pg_temp.wave('confirm', %L, null, 0)$q$, w3), 'wave_empty', 'confirming an empty wave');

  -- 12. The history: every founder action, who and when, counts only; newest first in the report.
  j := public.app_founder_waitlist_waves() -> 'history';
  reset role;
  if (select array_agg(action order by id) from ops.waitlist_wave_events)
     <> array['created', 'members_added', 'limit_changed', 'members_added', 'members_removed', 'confirmed', 'created', 'members_added', 'cancelled',
              'created', 'members_added', 'members_removed'] then
    raise exception 'FAIL: the history is not every action in order: %', (select array_agg(action order by id) from ops.waitlist_wave_events);
  end if;
  if exists (select 1 from ops.waitlist_wave_events where actor <> '00000000-0000-4000-8000-0000000e7f01' or occurred_at is null)
     or j -> 0 ->> 'action' <> 'members_removed' or (j -> 0 ->> 'number')::int <> 3 or jsonb_array_length(j) <> 12 then
    raise exception 'FAIL: who and when are not recorded, or the report is not newest first: %', j;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'waitlist_wave_events'
             and column_name not in ('id', 'wave_id', 'action', 'actor', 'occurred_at', 'changed', 'members', 'size_limit')) then
    raise exception 'FAIL: the wave history holds more than counts';
  end if;
  perform pg_temp.expect_error('update ops.waitlist_wave_events set changed = 0', 'append-only', 'changing the history');
  perform pg_temp.expect_error('delete from ops.waitlist_wave_events', 'append-only', 'deleting the history');
  perform pg_temp.expect_error('truncate ops.waitlist_wave_events', 'append-only', 'truncating the history');
  -- Nothing new about an applicant is stored: the members hold an id, a cohort and a size band.
  if exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'waitlist_wave_members'
             and column_name not in ('waitlist_id', 'wave_id', 'cohort', 'creator_tier', 'added_at')) then
    raise exception 'FAIL: wave members hold more than an id, a cohort and a size band';
  end if;
end $$;

do $$ begin raise notice 'PASS: SP-PRODUCT-005A invitation waves: founder only; shortlisted applicants only, within the limit and the hard maximum of 50; one wave per applicant and no double invitation; sent only once the founder confirms; per-wave acceptance; membership follows the copy and the invitation; append-only history of counts'; end $$;

rollback;
