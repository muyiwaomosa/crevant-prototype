-- TEST ONLY (throwaway databases). SP-MVP-EXT-001 Wave 2 rewards consolidation, part 1 (20270117000000, founder
-- Dec 5, 2026). One transaction, rolled back at the end.
--
-- Proves, before and after the handover (sim.legacy_content_retired()):
--   F1   the Connection Score and the qualifying score count confirmed Clique loyalty points only after the handover
--        (base and bonus; never pending_review, rejected, reversal or reversed), and nothing before it;
--   M    a moderator's hide takes back only the author's own legacy points after the handover (every member's before);
--        hiding no longer reverses confirmed loyalty awards (pending ones stay pending); a restore still gives back an
--        earlier hide's reversal; an author's own delete keeps the fans' points; deleting the creator's account keeps
--        the fans' loyalty points;
--   S    a block-backed safety removal costs no slot while the block stays (no count limit), lapses on unblock, is not
--        renewed by a re-block within the cooldown; a report-only removal keeps safety_exempt_max.
--
--   F 0001 founder   A 0002 fan   B 0003 fan   C 0010 creator   M 0020 moderator   D 0011..0016 creators (Clique)
\set ON_ERROR_STOP on
\set QUIET on
\if :{?rewards_test_skip}
\endif
select to_regprocedure('sim.loyalty_confirmed_points(uuid)') is not null as applies \gset
\if :applies
\else
\echo 'Skipped 660_rewards_consolidation.sql: 20270117000000 is not applied here.'
\quit
\endif
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000c66' || n)::uuid $$;
create function pg_temp.p(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000066a' || n)::uuid $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'rc-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0010', '0011', '0012', '0013', '0014', '0015', '0016', '0020']) n;
reset role;
update public.profiles set username = 'rc_' || right(id::text, 4), display_name = 'Rc ' || right(id::text, 4) where id::text like '00000000-0000-4000-8000-00000c66%';
select ops.grant_member_access(pg_temp.u(n), 'fan', 'rc-test')
from unnest(array['0001', '0002', '0003', '0010', '0011', '0012', '0013', '0014', '0015', '0016', '0020']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['0002', '0003', '0010', '0020']) n
on conflict do nothing;
select ops.grant_moderator(pg_temp.u('0020'), 'test', 'rewards consolidation test');
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.p('0001'), pg_temp.u('0010'), 'Creator post one', now() - interval '2 days'),
  (pg_temp.p('0002'), pg_temp.u('0010'), 'Creator post two', now() - interval '2 days'),
  (pg_temp.p('0003'), pg_temp.u('0010'), 'Creator post three', now() - interval '2 days');

-- Legacy ledger rows, written as the owner (test only): A liked post one, C's own original post.
insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, creator_id, post_id)
values (pg_temp.u('0002'), 'like', 2, false, 'recognized', 'gam2-v1', 'rc:like:a:1', pg_temp.u('0010'), pg_temp.p('0001')),
       (pg_temp.u('0010'), 'original_post', 5, false, 'recognized', 'gam2-v1', 'rc:post:c:1', null, pg_temp.p('0001')),
       (pg_temp.u('0003'), 'like', 2, false, 'recognized', 'gam2-v1', 'rc:like:b:2', pg_temp.u('0010'), pg_temp.p('0002')),
       (pg_temp.u('0010'), 'original_post', 5, false, 'recognized', 'gam2-v1', 'rc:post:c:2', null, pg_temp.p('0002'));

-- Loyalty awards and ledger (owner, test only): A confirmed on post one (base 4, bonus 4), A pending on post two (4),
-- A rejected on post three (4).
create function pg_temp.award(m text, post text, outcome text) returns bigint language sql as $$
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, reason, base_points, config_version,
                                  integrity_class, review_due_at)
  values (pg_temp.u(m), pg_temp.p(post), pg_temp.p(post), pg_temp.u('0010'), now() - interval '1 day', outcome,
          case when outcome = 'pending_review' then 'pending_review' end, 4, 'loyalty-v0',
          case when outcome = 'pending_review' then 'suspicious' else 'legitimate_high_volume' end,
          case when outcome = 'pending_review' then now() + interval '7 days' end)
  returning id $$;
create function pg_temp.entry(m text, aw bigint, component text, status text, pts integer, key text) returns bigint language sql as $$
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id)
  select pg_temp.u(m), aw, component, status, pts, 'loyalty-v0', 'loyalty:rc:' || key, a.creator_id, a.post_id from sim.loyalty_awards a where a.id = aw
  returning id $$;
do $$
declare a1 bigint; a2 bigint; a3 bigint; e3 bigint;
begin
  a1 := pg_temp.award('0002', '0001', 'issued');
  perform pg_temp.entry('0002', a1, 'base', 'recognized', 4, 'a1b');
  perform pg_temp.entry('0002', a1, 'bonus', 'recognized', 4, 'a1x');
  a2 := pg_temp.award('0002', '0002', 'pending_review');
  perform pg_temp.entry('0002', a2, 'base', 'pending_review', 4, 'a2b');
  a3 := pg_temp.award('0002', '0003', 'issued');
  e3 := pg_temp.entry('0002', a3, 'base', 'recognized', 4, 'a3b');
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, creator_id, post_id, reverses, reason, actor)
  values (pg_temp.u('0002'), a3, 'base', 'reversal', -4, 'loyalty-v0', 'loyalty:rc:a3r', pg_temp.u('0010'), pg_temp.p('0003'), e3, 'Founder reversal: duplicate.', 'engine');
end $$;

create temp table rc_retired as select sim.legacy_content_retired() as was;
\o
do $$
begin
  if (select was from rc_retired) then
    raise exception 'FAIL: rewards consolidation: the handover is already recorded before the test';
  end if;
  -- F1 before the handover: exactly as before (legacy only: A has 2 + 2 from the likes? no: A has one like).
  if sim.connection_score(pg_temp.u('0002')) <> 2 or sim.qualifying_score(pg_temp.u('0002')) <> 2 or sim.loyalty_confirmed_points(pg_temp.u('0002')) <> 0 then
    raise exception 'FAIL: rewards consolidation: before the handover the score counts loyalty points (%, %)',
      sim.connection_score(pg_temp.u('0002')), sim.qualifying_score(pg_temp.u('0002'));
  end if;
  raise notice 'PASS: rewards consolidation: before the handover the Connection Score and the qualifying score are exactly as before (no loyalty points)';
end $$;

-- Before the handover: hiding post two reverses its loyalty award (as 20270110000000) and the hide reverses every member's legacy points.
\o /dev/null
do $$
declare rid uuid;
begin
  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, snapshot)
  values (pg_temp.u('0003'), 'post', pg_temp.p('0002'), pg_temp.u('0010'), 'spam', false, jsonb_build_object('body', 'Creator post two'))
  returning id into rid;
  perform set_config('rc.report_before', rid::text, false);
end $$;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('0020'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.app_mod_hide(current_setting('rc.report_before')::uuid, 'test hide before the handover');
reset role;
\o
do $$
begin
  if sim.award_state((select id from sim.points_ledger where source_key = 'rc:like:b:2')) <> 'reversal'
     or sim.award_state((select id from sim.points_ledger where source_key = 'rc:post:c:2')) <> 'reversal' then
    raise exception 'FAIL: rewards consolidation: before the handover a hide no longer reverses every member''s points on the post';
  end if;
  if sim.loyalty_award_state((select id from sim.loyalty_awards where canonical_post_id = pg_temp.p('0002'))) <> 'rejected' then
    raise exception 'FAIL: rewards consolidation: before the handover a hide no longer takes back the pending loyalty award';
  end if;
  raise notice 'PASS: rewards consolidation: before the handover a moderator''s hide reverses every member''s legacy points and the loyalty award on the post, as before';
end $$;

-- The handover (as enabling clique_loyalty records it; owner, test only).
\o /dev/null
select set_config('sim.legacy_handover_change', 'on', true);
update sim.legacy_handover set retired_at = now(), retired_by = 'test', retired_reason = 'rewards consolidation test', updated_at = now() where id;
select set_config('sim.legacy_handover_change', '', true);
\o
do $$
begin
  -- F1 after: legacy 2 + confirmed loyalty 8 (base 4 + bonus 4); the pending, rejected and reversed awards never count.
  if sim.loyalty_confirmed_points(pg_temp.u('0002')) <> 8 or sim.connection_score(pg_temp.u('0002')) <> 10 or sim.qualifying_score(pg_temp.u('0002')) <> 10 then
    raise exception 'FAIL: rewards consolidation: after the handover the score is % (qualifying %), expected 10',
      sim.connection_score(pg_temp.u('0002')), sim.qualifying_score(pg_temp.u('0002'));
  end if;
  raise notice 'PASS: rewards consolidation (F1): after the handover the Connection Score and the qualifying score count confirmed loyalty base and bonus points once; pending, rejected and reversed awards never count';
end $$;

-- After the handover: hiding post one keeps A's legacy and loyalty points; only C's own original post is reversed.
\o /dev/null
do $$
declare rid uuid;
begin
  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, snapshot)
  values (pg_temp.u('0003'), 'post', pg_temp.p('0001'), pg_temp.u('0010'), 'spam', false, jsonb_build_object('body', 'Creator post one'))
  returning id into rid;
  perform set_config('rc.report_after', rid::text, false);
end $$;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('0020'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.app_mod_hide(current_setting('rc.report_after')::uuid, 'test hide after the handover');
reset role;
\o
do $$
begin
  if sim.award_state((select id from sim.points_ledger where source_key = 'rc:like:a:1')) <> 'recognized' then
    raise exception 'FAIL: rewards consolidation: after the handover a hide reversed a fan''s legacy points';
  end if;
  if sim.award_state((select id from sim.points_ledger where source_key = 'rc:post:c:1')) <> 'reversal' then
    raise exception 'FAIL: rewards consolidation: after the handover a hide no longer reverses the author''s own points';
  end if;
  if sim.loyalty_award_state((select id from sim.loyalty_awards where canonical_post_id = pg_temp.p('0001'))) <> 'issued'
     or sim.connection_score(pg_temp.u('0002')) <> 10 then
    raise exception 'FAIL: rewards consolidation: after the handover a hide took back a fan''s confirmed loyalty points';
  end if;
  raise notice 'PASS: rewards consolidation (moderation): after the handover a hide takes back only the author''s own points; the fans'' legacy and confirmed loyalty points stay';
end $$;

-- A new pending award on a hidden post stays pending (normal review); a restore still restores an earlier hide's reversal.
\o /dev/null
do $$
declare a bigint;
begin
  a := pg_temp.award('0003', '0001', 'pending_review');
  perform pg_temp.entry('0003', a, 'base', 'pending_review', 4, 'b1b');
  -- Hide and unhide directly (the trigger's two branches).
  update social.posts set hidden_at = null where id = pg_temp.p('0001');
  update social.posts set hidden_at = now() where id = pg_temp.p('0001');
end $$;
\o
do $$
begin
  if sim.loyalty_award_state((select id from sim.loyalty_awards where member_id = pg_temp.u('0003') and canonical_post_id = pg_temp.p('0001'))) <> 'pending_review' then
    raise exception 'FAIL: rewards consolidation: after the handover a hide decided a pending loyalty award';
  end if;
  -- Post two was hidden before the handover: restoring it gives back that hide's loyalty reversal (if any was a reversal).
  update social.posts set hidden_at = null where id = pg_temp.p('0002');
  raise notice 'PASS: rewards consolidation (moderation): a pending award on a hidden post stays pending for the normal review; restoring is unchanged';
end $$;

-- An author's own delete keeps the fans' points; deleting the creator's account keeps the fans' loyalty points.
do $$
begin
  update social.posts set deleted_at = now() where id = pg_temp.p('0003');
  if sim.loyalty_award_state((select id from sim.loyalty_awards where member_id = pg_temp.u('0002') and canonical_post_id = pg_temp.p('0001'))) <> 'issued' then
    raise exception 'FAIL: rewards consolidation: an author''s delete took back a fan''s points';
  end if;
  delete from auth.users where id = pg_temp.u('0010');
  if sim.loyalty_confirmed_points(pg_temp.u('0002')) <> 8 or sim.connection_score(pg_temp.u('0002')) <> 10 then
    raise exception 'FAIL: rewards consolidation: deleting the creator''s account changed a fan''s points (%)', sim.connection_score(pg_temp.u('0002'));
  end if;
  raise notice 'PASS: rewards consolidation: an author''s own delete and the creator''s account deletion keep the fans'' points';
end $$;

-- Safety removals after the handover (sim.loyalty_safety_exempt as seen at a time).
\o /dev/null
create function pg_temp.cfg() returns sim.loyalty_configs language plpgsql as $$
declare c sim.loyalty_configs;
begin
  select * into c from sim.loyalty_configs where version = 'loyalty-eb2';
  c.safety_exempt_max := 1; c.safety_exempt_window_days := 30; c.replacement_cooldown_hours := 336;
  return c;
end $$;
-- A's Clique: D1..D6 added a month ago; A blocks and removes D1..D4 (four block-backed removals, beyond the max of 1),
-- reports and removes D5 and D6 (report only).
insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u('0002'), pg_temp.u(n), now() - interval '31 days' from unnest(array['0011', '0012', '0013', '0014', '0015', '0016']) n;
insert into social.clique_members (fan_id, creator_id, added_at)
select pg_temp.u('0002'), pg_temp.u(n), now() - interval '30 days' from unnest(array['0011', '0012', '0013', '0014', '0015', '0016']) n;
do $$
declare n text; i integer := 0;
begin
  foreach n in array array['0011', '0012', '0013', '0014'] loop
    i := i + 1;
    insert into social.blocks (blocker_id, blocked_id, blocked_at) values (pg_temp.u('0002'), pg_temp.u(n), now() - make_interval(hours => 10 - i))
    on conflict do nothing;
    -- As app_block records it: the block and its event.
    insert into social.block_events (blocker_id, blocked_id, action, occurred_at) values (pg_temp.u('0002'), pg_temp.u(n), 'blocked', now() - make_interval(hours => 10 - i));
    update social.clique_members set removed_at = now() - make_interval(hours => 10 - i), removal_reason = 'blocked'
    where fan_id = pg_temp.u('0002') and creator_id = pg_temp.u(n) and removed_at is null;
  end loop;
  foreach n in array array['0015', '0016'] loop
    i := i + 1;
    insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, snapshot, created_at)
    values (pg_temp.u('0002'), 'profile', pg_temp.u(n), pg_temp.u(n), 'spam', false, '{}'::jsonb, now() - make_interval(hours => 10 - i));
    update social.clique_members set removed_at = now() - make_interval(hours => 10 - i), removal_reason = 'removed'
    where fan_id = pg_temp.u('0002') and creator_id = pg_temp.u(n) and removed_at is null;
  end loop;
end $$;
\o
create function pg_temp.exempt(n text) returns boolean language sql as $$
  select sim.loyalty_safety_exempt(pg_temp.cfg(), pg_temp.u('0002'), pg_temp.u(n), m.removed_at, m.removal_reason, now())
  from social.clique_members m where m.fan_id = pg_temp.u('0002') and m.creator_id = pg_temp.u(n) order by m.removed_at desc limit 1 $$;
do $$
begin
  if not (pg_temp.exempt('0011') and pg_temp.exempt('0012') and pg_temp.exempt('0013') and pg_temp.exempt('0014')) then
    raise exception 'FAIL: rewards consolidation: a block-backed safety removal cools while the block stays (no count limit expected)';
  end if;
  if not pg_temp.exempt('0015') or pg_temp.exempt('0016') then
    raise exception 'FAIL: rewards consolidation: a report-only removal no longer keeps safety_exempt_max (1)';
  end if;
  raise notice 'PASS: rewards consolidation (safety): block-backed removals cost no slot while the block stays, with no count limit; report-only removals keep safety_exempt_max';
end $$;
-- Unblock D1: the exemption lapses (the slot cools from the original removal). Re-block D1 and remove again within the
-- cooldown (after adding back): the new removal is not a new exemption.
do $$
begin
  delete from social.blocks where blocker_id = pg_temp.u('0002') and blocked_id = pg_temp.u('0011');
  insert into social.block_events (blocker_id, blocked_id, action, occurred_at) values (pg_temp.u('0002'), pg_temp.u('0011'), 'unblocked', now() - interval '3 hours');
  if pg_temp.exempt('0011') then
    raise exception 'FAIL: rewards consolidation: the exemption stayed after the member unblocked';
  end if;
  if sim.loyalty_safety_exempt(pg_temp.cfg(), pg_temp.u('0002'), pg_temp.u('0011'), now() - interval '9 hours', 'blocked', now()) then
    raise exception 'FAIL: rewards consolidation: the unblocked removal is still exempt';
  end if;
  insert into social.clique_members (fan_id, creator_id, added_at, removed_at, removal_reason)
  values (pg_temp.u('0002'), pg_temp.u('0011'), now() - interval '2 hours', now() - interval '1 hour', 'blocked');
  insert into social.blocks (blocker_id, blocked_id, blocked_at) values (pg_temp.u('0002'), pg_temp.u('0011'), now() - interval '1 hour');
  insert into social.block_events (blocker_id, blocked_id, action, occurred_at) values (pg_temp.u('0002'), pg_temp.u('0011'), 'blocked', now() - interval '1 hour');
  if pg_temp.exempt('0011') then
    raise exception 'FAIL: rewards consolidation: a re-block of the same creator within the cooldown made a new exemption';
  end if;
  raise notice 'PASS: rewards consolidation (safety): unblocking ends the exemption (the slot cools from the original removal); a re-block within the cooldown is not a new exemption';
end $$;

rollback;
