-- STAGING ONLY. Automatic confirmation of legitimate qualified referrals (20270124300000), in ONE transaction that is
-- ALWAYS ROLLED BACK. Run by scripts/db/staging-acceptance.sh (manifest scripts/db/staging-acceptance/MANIFEST;
-- workflow "Staging acceptance", suite sql), or by hand:
--   STAGING_FOUNDER_ACCOUNT_ID=... psql "$STAGING_DB_URL" -X -f scripts/db/staging-acceptance/referral-auto-confirm.sql
-- Ends with one line: REFERRAL AUTO-CONFIRM ACCEPTANCE: PASS, or an error naming the rows that failed.
--
-- Rows: off (with the switch off a referral waits for the founder, as today), auto (with the switch on the joiner's
-- first follow confirms it at once through the founder's own decision, by the system: 10 CP, in the pool, key
-- review:<award>:system), kept (a referral with an integrity flag between the two accounts stays pending with its
-- reason), reconcile (the reconciliation confirms the referral that was waiting, keeps the flagged one; a second run
-- confirms nothing twice), conflict (founder decision D1: a referral involving the founder, kept for review, is marked
-- founder_related in the founder's queue; the founder cannot approve it in the app (founder_conflict); the owner
-- approval with a written justification approves it once and records it), once (no acceptance award has more than one
-- decision), gate.
--
-- Nothing is kept. The switch is turned on, and the loyalty handover recorded if staging has not recorded it yet,
-- only inside this transaction; every account, registration, follow, award, decision, escalation and reconciliation
-- below disappears at its end, and no other session ever sees any of it. The reconciliation also reads (and, inside
-- this transaction only, decides) referrals already waiting on staging: none of that is kept either, and only this
-- script's own referrals are checked. The accounts are made by scripts/db/staging-acceptance/accounts-lib.sql
-- (@staging-acceptance.invalid addresses, marked as test data, 'tester' members only), with the launch gate opened
-- and closed again inside this transaction, as sp-act-001.sql does.
--
-- Refuses, changing nothing: member Production (env_identity.marker), a database whose launch founder is not
-- STAGING_FOUNDER_ACCOUNT_ID (the staging founder, a staging environment secret), a database without 20270124300000,
-- and a connection that is not the database owner.
\set ON_ERROR_STOP on
\pset footer off
\pset null '-'
-- The helpers are included inside this transaction, not as a transaction of their own.
\set embedded 1
\getenv sa_founder STAGING_FOUNDER_ACCOUNT_ID
\if :{?sa_founder}
\else
  \set sa_founder ''
\endif

begin;
set local lock_timeout = '10s';
set local statement_timeout = '300s';
select set_config('sa.founder', lower(btrim(:'sa_founder')), true) <> '' as founder_given,
       set_config('sa.salt', gen_random_uuid()::text, true) is not null as run_salt;

-- 0. Where we are. Nothing has been changed yet.
do $$
declare
  v_founder text := current_setting('sa.founder');
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); the referral auto-confirm acceptance runs on staging only';
  end if;
  if v_founder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id = v_founder::uuid) then
    raise exception 'refused: this database''s launch founder is not the staging founder account (STAGING_FOUNDER_ACCOUNT_ID); the referral auto-confirm acceptance runs on staging only';
  end if;
  if pg_catalog.to_regprocedure('ops.reconcile_referral_auto_confirm(text, text)') is null then
    raise exception 'refused: ops.reconcile_referral_auto_confirm is missing: 20270124300000_referral_auto_confirm is not applied here';
  end if;
  if not pg_catalog.has_function_privilege('ops.set_external_access(text, boolean, text)', 'execute')
     or not pg_catalog.has_function_privilege('ops.reconcile_referral_auto_confirm(text, text)', 'execute') then
    raise exception 'refused: the connection is not the database owner';
  end if;
end $$;
-- The launch gate as it is now; it must be exactly this at the end.
select set_config('sa.gate_open', (select s.external_access_approved::text from ops.member_launch_settings s where s.id), true) as gate_open_at_start,
       set_config('sa.switch_at_start', (select f.enabled::text from ops.feature_switches f where f.feature = 'referral_auto_confirm'), true) as switch_at_start;

\ir accounts-lib.sql

create temporary table sa_result (n serial, row_id text, criterion text, pass boolean, evidence text) on commit drop;
create function pg_temp.sa_row(p_row text, p_criterion text, p_pass boolean, p_evidence text) returns void language sql as $$
  insert into sa_result (row_id, criterion, pass, evidence) values (p_row, p_criterion, coalesce(p_pass, false), left(coalesce(p_evidence, '-'), 500)) $$;
create temporary table sa_people (k text primary key, id uuid not null, display text not null) on commit drop;
create function pg_temp.sa_p(p_k text) returns uuid language sql stable as $$ select id from sa_people where k = p_k $$;
create function pg_temp.sa_award(p_k text) returns sim.points_ledger language sql stable as $$
  select * from sim.points_ledger l where l.source_key = 'referral:' || pg_temp.sa_p(p_k) and l.reverses is null $$;
create function pg_temp.sa_decisions(p_k text) returns text language sql stable as $$
  select coalesce(string_agg(d.status || '@' || split_part(d.source_key, ':', 3), ',' order by d.id), '')
  from sim.points_ledger d where d.reverses = (pg_temp.sa_award(p_k)).id and d.status in ('approved', 'rejected') $$;
create function pg_temp.sa_follow(p_k text) returns void language sql as $$
  insert into social.follow_events (follower_id, creator_id, action) values (pg_temp.sa_p(p_k), pg_temp.sa_p('c'), 'followed') $$;

-- 1. The test accounts (inside this transaction only): R refers; A, B and W join through R's link for creator C.
do $$
declare
  s text := current_setting('sa.salt');
  tag text := left(replace(current_setting('sa.salt'), '-', ''), 8);
  p record;
  v_code text;
  link ops.registration_links;
begin
  perform pg_temp.sa_gate(true);
  for p in select * from (values ('r', 'Referral acceptance referrer'), ('c', 'Referral acceptance creator'), ('a', 'Referral acceptance joiner'),
                                 ('b', 'Referral acceptance flagged joiner'), ('w', 'Referral acceptance waiting joiner'),
                                 ('f', 'Referral acceptance founder''s joiner')) x(k, display) loop
    insert into sa_people values (p.k, pg_temp.sa_account(pg_temp.sa_id(s, 'rac-' || p.k), 'sa-' || tag || '-rac-' || p.k || '@staging-acceptance.invalid',
                                                         p.display, 'sa_' || tag || '_rac_' || p.k, true, true, true, null), p.display);
  end loop;
  perform pg_temp.sa_gate(false);
  v_code := pg_temp.sa_get(pg_temp.sa_p('r'), 'select public.app_my_referral_link()') #>> '{}';
  select * into link from ops.registration_links l where l.code = v_code;
  insert into ops.registrations (user_id, link_id, kind, referrer_id, creator_id, cohort, account_created_at)
  select x.id, link.id, 'referral', pg_temp.sa_p('r'), pg_temp.sa_p('c'), 'tester', u.created_at
  from sa_people x join auth.users u on u.id = x.id where x.k in ('a', 'b', 'w');
  -- The consolidated referral (one 10 CP award) is written after the loyalty handover; staging has recorded it since
  -- Dec 4. If not, it is recorded here, inside this transaction only. Rewards are taken off pause the same way.
  if not sim.legacy_content_retired() then
    perform set_config('sim.legacy_handover_change', 'on', true);
    update sim.legacy_handover set retired_at = now(), retired_by = 'staging-acceptance', retired_reason = 'referral auto-confirm acceptance (rolled back)',
      updated_at = now() where id;
    perform set_config('sim.legacy_handover_change', '', true);
  end if;
  update sim.reward_settings set paused = false where id and paused;
  update ops.feature_switches set enabled = false where feature = 'referral_auto_confirm' and enabled;
end $$;

-- Row off: with the switch off, W's first follow writes the referral and it waits for the founder, as today.
do $$
begin
  perform pg_temp.sa_follow('w');
  perform pg_temp.sa_row('off', 'switch off: the qualified referral waits for the founder (pending, no decision, no escalation)',
    (pg_temp.sa_award('w')).points = 10 and sim.award_state((pg_temp.sa_award('w')).id) = 'pending_review' and pg_temp.sa_decisions('w') = ''
      and not exists (select 1 from sim.referral_escalations e where e.award_id = (pg_temp.sa_award('w')).id),
    pg_catalog.format('award %s, state %s', pg_temp.sa_award('w'), sim.award_state((pg_temp.sa_award('w')).id)));
exception when others then
  perform pg_temp.sa_row('off', 'switch off', false, 'error: ' || sqlerrm);
end $$;

-- Row auto: switch on (inside this transaction only); A's first follow confirms the referral at once.
update ops.feature_switches set enabled = true where feature = 'referral_auto_confirm';
do $$
declare a sim.points_ledger; d sim.points_ledger;
begin
  perform pg_temp.sa_follow('a');
  a := pg_temp.sa_award('a');
  select * into d from sim.points_ledger x where x.reverses = a.id and x.status = 'approved';
  perform pg_temp.sa_row('auto', 'switch on: the first follow confirms the referral through the founder''s decision, by the system (10 CP, in the pool)',
    a.points = 10 and a.redeemable and sim.award_state(a.id) = 'approved' and d.source_key = 'review:' || a.id || ':system'
      and d.points = 0 and d.member_id = pg_temp.sa_p('r') and sim.in_pool(a.id) and pg_temp.sa_decisions('a') = 'approved@system'
      and sim.referral_auto_confirm(a.id, 'auto') = 'already_decided',
    pg_catalog.format('award %s points %s; decision %s', a.id, a.points, d.source_key));
exception when others then
  perform pg_temp.sa_row('auto', 'switch on', false, 'error: ' || sqlerrm);
end $$;

-- Row kept: an integrity flag between R and B keeps B's referral pending, with the reason recorded.
do $$
begin
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail)
  values ('reciprocal_engagement', pg_temp.sa_p('b'), pg_temp.sa_p('r'), current_date, '{"staging_acceptance": true}');
  perform pg_temp.sa_follow('b');
  perform pg_temp.sa_row('kept', 'an integrity concern keeps the referral pending for the founder, with its reason',
    sim.award_state((pg_temp.sa_award('b')).id) = 'pending_review' and pg_temp.sa_decisions('b') = ''
      and (select e.reasons from sim.referral_escalations e where e.award_id = (pg_temp.sa_award('b')).id order by e.id desc limit 1) = array['integrity_flag'],
    pg_catalog.format('reasons %s', (select e.reasons from sim.referral_escalations e where e.award_id = (pg_temp.sa_award('b')).id order by e.id desc limit 1)));
exception when others then
  perform pg_temp.sa_row('kept', 'an integrity concern', false, 'error: ' || sqlerrm);
end $$;

-- Row reconcile: the reconciliation confirms W's waiting referral and keeps B's; a second run confirms nothing twice.
do $$
declare r1 jsonb; r2 jsonb; w bigint := (pg_temp.sa_award('w')).id; b bigint := (pg_temp.sa_award('b')).id; esc bigint;
begin
  r1 := ops.reconcile_referral_auto_confirm('staging-acceptance', 'referral auto-confirm acceptance (rolled back)');
  esc := (select count(*) from sim.referral_escalations e where e.award_id = b);
  r2 := ops.reconcile_referral_auto_confirm('staging-acceptance', 'referral auto-confirm acceptance, second run (rolled back)');
  perform pg_temp.sa_row('reconcile', 'the reconciliation confirms the waiting referral, keeps the flagged one, and a second run changes nothing',
    (r1 -> 'confirmed_awards') @> pg_catalog.to_jsonb(w) and (r1 -> 'kept_awards') @> pg_catalog.to_jsonb(b)
      and not (r2 -> 'confirmed_awards') @> pg_catalog.to_jsonb(w) and (r2 -> 'kept_awards') @> pg_catalog.to_jsonb(b)
      and pg_temp.sa_decisions('w') = 'approved@system' and pg_temp.sa_decisions('b') = '' and pg_temp.sa_decisions('a') = 'approved@system'
      and (select count(*) from sim.referral_escalations e where e.award_id = b) = esc
      and (select count(*) from sim.referral_reconciliations x where x.actor = 'staging-acceptance') = 2,
    pg_catalog.format('first run %s; second run %s', r1 - 'confirmed_awards' - 'kept_awards', r2 - 'confirmed_awards' - 'kept_awards'));
exception when others then
  perform pg_temp.sa_row('reconcile', 'the reconciliation', false, 'error: ' || sqlerrm);
end $$;

-- Row conflict (D1): F joined through the staging founder's link; an integrity flag between them keeps the referral for
-- review. The award is written as sim.referral_award writes it (the follow path depends on the founder's own state).
do $$
declare
  v_founder uuid := current_setting('sa.founder')::uuid;
  a sim.points_ledger;
  q jsonb;
  e jsonb;
  r jsonb;
begin
  insert into ops.registrations (user_id, kind, referrer_id, creator_id, cohort, account_created_at)
  select x.id, 'referral', v_founder, pg_temp.sa_p('c'), 'tester', u.created_at from sa_people x join auth.users u on u.id = x.id where x.k = 'f';
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail)
  values ('reciprocal_engagement', pg_temp.sa_p('f'), v_founder, current_date, '{"staging_acceptance": true}');
  perform sim.referral_award(v_founder, 'qualified_referral', 'referral:' || pg_temp.sa_p('f'), null);
  a := pg_temp.sa_award('f');
  q := pg_temp.sa_get(v_founder, 'select json_agg(x) from public.app_founder_referral_queue() x');
  e := pg_temp.sa_try(v_founder, pg_catalog.format('select public.app_founder_review_referral(%s, true)', a.id));
  r := ops.approve_founder_referral(a.id, 'staging-acceptance', 'referral auto-confirm acceptance: the owner approval (rolled back)');
  perform pg_temp.sa_row('conflict', 'a founder referral kept for review: marked founder_related, not approvable by the founder in the app, approved once by the owner with a justification (recorded)',
    a.points = 10 and sim.referral_founder_related(a.id)
      and (select x -> 'founder_related' from jsonb_array_elements(q) x where (x ->> 'award_id')::bigint = a.id) = 'true'::jsonb
      and (select x -> 'review_reasons' from jsonb_array_elements(q) x where (x ->> 'award_id')::bigint = a.id) @> '["integrity_flag"]'::jsonb
      and e ->> 'error' = 'founder_conflict'
      and pg_temp.sa_decisions('f') = 'approved@owner-staging-acceptance' and sim.in_pool(a.id)
      and exists (select 1 from sim.founder_referral_approvals x where x.award_id = a.id and x.actor = 'staging-acceptance'
                    and x.concerns @> array['integrity_flag'] and x.justification like 'referral auto-confirm acceptance%'),
    pg_catalog.format('app approval: %s; owner approval: %s; decisions %s', e, r, pg_temp.sa_decisions('f')));
exception when others then
  perform pg_temp.sa_row('conflict', 'a founder referral kept for review', false, 'error: ' || sqlerrm);
end $$;

-- Row once: every acceptance referral has at most one decision, and exactly one award per joiner.
do $$
begin
  perform pg_temp.sa_row('once', 'one award per joiner, at most one decision per award',
    (select count(*) from sim.points_ledger l join sa_people x on l.source_key = 'referral:' || x.id) = 4
      and not exists (select 1 from sim.points_ledger d join sim.points_ledger l on l.id = d.reverses join sa_people x on l.source_key = 'referral:' || x.id
                      where d.status in ('approved', 'rejected') group by d.reverses having count(*) > 1),
    'awards ' || (select count(*) from sim.points_ledger l join sa_people x on l.source_key = 'referral:' || x.id));
end $$;

-- The launch gate is exactly as it began, and every membership given here is a marked acceptance tester.
do $$
begin
  perform pg_temp.sa_row('gate', 'the launch gate is as it began; every membership given here is a marked acceptance tester',
    not ((select s.external_access_approved::text from ops.member_launch_settings s where s.id) is distinct from current_setting('sa.gate_open'))
      and (select count(*) filter (where e.action = 'external_access_opened') - count(*) filter (where e.action = 'external_access_closed')
           from ops.member_launch_events e where e.actor = 'staging-acceptance') = 0
      and coalesce(current_setting('sa.gate', true), '') = ''
      and not exists (select 1 from ops.member_access a where a.updated_by = 'staging-acceptance'
                      and (a.cohort <> 'tester' or not exists (select 1 from auth.users u where u.id = a.user_id
                                                                 and u.raw_user_meta_data ->> 'staging_acceptance' = 'true'))),
    'external access open at start: ' || current_setting('sa.gate_open') || '; switch at start: ' || current_setting('sa.switch_at_start'));
end $$;

\echo ''
\echo '=== Referral auto-confirm acceptance rows (all inside this transaction; rolled back below) ==='
select row_id as "row", criterion, case when pass then 'pass' else 'FAIL' end as result, evidence from sa_result order by n;

do $$
declare
  bad text;
  rows_seen text;
begin
  select string_agg(distinct row_id, ', ') into bad from sa_result where not pass;
  select string_agg(distinct row_id, ',' order by row_id) into rows_seen from sa_result;
  if bad is not null then
    raise exception 'REFERRAL AUTO-CONFIRM ACCEPTANCE: FAIL (rows %; nothing kept)', bad;
  elsif rows_seen is distinct from 'auto,conflict,gate,kept,off,once,reconcile' then
    raise exception 'REFERRAL AUTO-CONFIRM ACCEPTANCE: FAIL (only rows % ran; nothing kept)', rows_seen;
  else
    raise notice 'REFERRAL AUTO-CONFIRM ACCEPTANCE: PASS (rows off, auto, kept, reconcile, conflict, once; % checks; nothing kept)', (select count(*) from sa_result);
  end if;
end $$;

rollback;
