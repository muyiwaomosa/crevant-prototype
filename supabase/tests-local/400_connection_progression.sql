-- TEST ONLY (throwaway databases). Connection progression (20261230000000,
-- SP-GAM-002): the gam2-v1 recognition schedule, the Clique multiplier and
-- its minimum age, likes and original posts, daily and per-pair limits, the
-- referral recognition on the founder's approval, the Connection Score and
-- levels, and the API, called as members and the founder call it.
--
--   F = ...f001 founder   A = ...a001 engaging member   C = ...c001 creator   D = ...d001 creator
--   R = ...e001 referrer  N = ...e002, M = ...e003 joined through R's link
--   T = ...7001 tester    X = ...b001 account without membership
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-0ca0c030' || n)::uuid, 'cp-' || n || '@example.test', now(), '{}'
from unnest(array['f001', 'a001', 'c001', 'd001', 'e001', 'e002', 'e003', '7001', 'b001']) n;
reset role;
update public.profiles p set username = 'cp_' || n, display_name = 'Cp ' || upper(n)
from unnest(array['f001', 'a001', 'c001', 'd001', 'e001', 'e002', 'e003', '7001', 'b001']) n
where p.id = ('00000000-0000-4000-8000-0ca0c030' || n)::uuid;

create function pg_temp.g(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0ca0c030' || n)::uuid $$;
grant execute on function pg_temp.g(text) to authenticated, anon;
-- Runs q as member n (or anon for n = 'anon'); a jsonb result, or {"error": ...}.
create function pg_temp.call(n text, q text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if n = 'anon' then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ca0c030' || n || '","role":"authenticated"}', true);
    set local role authenticated;
  end if;
  execute q into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.call(text, text) to authenticated, anon;
-- Runs a statement with no result as member n; raises on error.
create function pg_temp.run(n text, q text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0ca0c030' || n || '","role":"authenticated"}', true);
  set local role authenticated;
  execute q;
  reset role;
end $$;
grant execute on function pg_temp.run(text, text) to authenticated;
create function pg_temp.pts(m text) returns text language sql as $$
  select coalesce((select string_agg(action || ':' || points || ':' || status || case when clique then ':clique' else '' end, ',' order by id)
                   from sim.points_ledger where member_id = pg_temp.g(m)), '') $$;
create function pg_temp.score(m text) returns bigint language sql as $$ select sim.connection_score(pg_temp.g(m)) $$;

update ops.member_launch_settings set founder_user_id = pg_temp.g('f001') where id;
select ops.grant_member_access(pg_temp.g('f001'), 'founder', 'cp-test');
select ops.grant_member_access(pg_temp.g(n), 'fan', 'cp-test') from unnest(array['a001', 'c001', 'd001', 'e001', 'e002', 'e003']) n;
select ops.grant_member_access(pg_temp.g('7001'), 'tester', 'cp-test');
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.g(n), 'adult-v1', 'test' from unnest(array['f001', 'a001', 'c001', 'd001', 'e001', 'e002', 'e003', '7001']) n
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 0. gam2-v1 is active (the d6-v1 rows are checked unchanged by 046).
do $$
begin
  if (select rule_version from sim.reward_settings where id) <> 'gam2-v1' then
    raise exception 'FAIL: connection: gam2-v1 is not the active rule version';
  end if;
  raise notice 'PASS: connection: gam2-v1 is the active rule version';
end $$;

-- ---------------------------------------------------------------------------
-- 1. Original posts: 10 once per post, through the app; deleted posts reversed; 5 a day.
do $$
declare p uuid;
begin
  p := (pg_temp.call('c001', 'select to_jsonb(public.app_create_post(''C first post for the connection test''))') #>> '{}')::uuid;
  if p is null or pg_temp.pts('c001') <> 'original_post:10:recognized' then
    raise exception 'FAIL: original post: %', pg_temp.pts('c001');
  end if;
  perform set_config('cp.c_post1', p::text, false);
  p := (pg_temp.call('c001', 'select to_jsonb(public.app_create_post(''C post to delete''))') #>> '{}')::uuid;
  perform pg_temp.run('c001', format('select public.app_delete_post(%L)', p));
  if pg_temp.pts('c001') <> 'original_post:10:recognized,original_post:10:recognized,original_post:-10:reversal' or pg_temp.score('c001') <> 10 then
    raise exception 'FAIL: deleted post: %', pg_temp.pts('c001');
  end if;
  if (pg_temp.call('c001', format('select public.app_latest_award(%L, %L)', p, 'original_post')) ->> 'status') <> 'none' then
    raise exception 'FAIL: deleted post: the latest award still shows points';
  end if;
  raise notice 'PASS: original post: 10 points once when published, reversed (a new row) when the author deletes it';
end $$;
-- Posting and deleting can't farm points: the daily limit counts every award, kept or reversed (5 a day).
insert into social.posts (author_id, body) select pg_temp.g('c001'), 'C extra post ' || i from generate_series(1, 5) i;
do $$
begin
  if (select count(*) from sim.points_ledger where member_id = pg_temp.g('c001') and action = 'original_post' and reverses is null) <> 5 then
    raise exception 'FAIL: post daily limit: % awards', (select count(*) from sim.points_ledger where member_id = pg_temp.g('c001') and action = 'original_post' and reverses is null);
  end if;
  raise notice 'PASS: original post: at most 5 awarded a day, deleted ones included';
end $$;
-- The official account and anyone without active membership earn nothing by posting; a moderator's hide is left to moderation.
insert into social.posts (id, author_id, body) values (pg_temp.g('9b01'), pg_temp.g('b001'), 'X has no membership');
insert into social.posts (id, author_id, body) values (pg_temp.g('9d01'), pg_temp.g('d001'), 'D post one'),
  (pg_temp.g('9d02'), pg_temp.g('d001'), 'D post two');
update social.posts set hidden_at = now(), deleted_at = now() where id = pg_temp.g('9d02');
do $$
begin
  if pg_temp.pts('b001') <> '' then
    raise exception 'FAIL: original post: an account without membership earned %', pg_temp.pts('b001');
  end if;
  if exists (select 1 from sim.points_ledger where source_key = 'post-deleted:' || pg_temp.g('9d02')) then
    raise exception 'FAIL: original post: a moderator''s hide was reversed as a deletion (the restore would not bring it back)';
  end if;
  raise notice 'PASS: original post: only active members earn; a moderator''s hide is not treated as the author deleting it';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Likes: 1 point once per member and post; unlike and like again never award again; never your own.
do $$
declare p uuid := current_setting('cp.c_post1')::uuid; r jsonb;
begin
  perform pg_temp.run('a001', format('select public.app_like(%L)', p));
  perform pg_temp.run('a001', format('select public.app_unlike(%L)', p));
  perform pg_temp.run('a001', format('select public.app_like(%L)', p));
  perform pg_temp.run('c001', format('select public.app_like(%L)', p));
  if pg_temp.pts('a001') <> 'like:1:recognized' then
    raise exception 'FAIL: likes: %', pg_temp.pts('a001');
  end if;
  if (select count(*) from sim.points_ledger where member_id = pg_temp.g('c001') and action = 'like') <> 0 then
    raise exception 'FAIL: likes: liking your own post earned points';
  end if;
  r := pg_temp.call('a001', format('select public.app_latest_award(%L, %L)', p, 'like'));
  if r <> '{"status": "recognized", "points": 1, "clique": false}'::jsonb then
    raise exception 'FAIL: likes: latest award %', r;
  end if;
  raise notice 'PASS: likes: 1 point once per member and post, not again after unlike and like, never for your own post';
end $$;

-- ---------------------------------------------------------------------------
-- 3. General contributions and the Clique multiplier (5x, only for a Clique at least 24 hours old).
do $$
declare p uuid := current_setting('cp.c_post1')::uuid; d uuid := pg_temp.g('9d01'); r jsonb;
begin
  perform pg_temp.run('a001', format('select public.app_follow(%L, %L)', pg_temp.g('c001'), 'profile'));
  perform pg_temp.run('a001', format('select public.app_follow(%L, %L)', pg_temp.g('d001'), 'profile'));
  perform pg_temp.run('a001', format('select public.app_clique_add(%L)', pg_temp.g('c001')));
  -- Added just now: no multiplier yet (add, engage, remove earns nothing extra).
  perform pg_temp.run('a001', format('select public.app_save(%L)', p));
  if pg_temp.pts('a001') <> 'like:1:recognized,save:2:recognized' then
    raise exception 'FAIL: Clique: a Clique added just now applied the multiplier: %', pg_temp.pts('a001');
  end if;
end $$;
-- The Clique membership has now existed for 25 hours (test only: the history guard is set aside to age it).
alter table social.clique_members disable trigger clique_members_append_only;
update social.clique_members set added_at = now() - interval '25 hours' where fan_id = pg_temp.g('a001') and creator_id = pg_temp.g('c001') and removed_at is null;
alter table social.clique_members enable trigger clique_members_append_only;
do $$
declare p uuid := current_setting('cp.c_post1')::uuid; d uuid := pg_temp.g('9d01'); r jsonb;
begin
  perform pg_temp.run('a001', format('select public.app_add_comment(%L, %L)', p, 'Short'));                                    -- not meaningful
  perform pg_temp.run('a001', format('select public.app_add_comment(%L, %L)', p, 'This really helped me plan my month.'));     -- 15
  perform pg_temp.run('a001', format('select public.app_repost(%L)', p));                                                       -- 25
  perform pg_temp.run('a001', format('select public.app_record_share(%L, %L)', p, 'copy_link'));                                -- 25
  perform pg_temp.run('a001', format('select public.app_record_share(%L, %L)', p, 'share_sheet'));                              -- same post: nothing
  perform pg_temp.run('a001', format('select public.app_unrepost(%L)', p));
  perform pg_temp.run('a001', format('select public.app_repost(%L)', p));                                                       -- again: nothing
  -- D is not in A's Clique: general points.
  perform pg_temp.run('a001', format('select public.app_like(%L)', d));                                                         -- 1
  perform pg_temp.run('a001', format('select public.app_save(%L)', d));                                                         -- 2
  perform pg_temp.run('a001', format('select public.app_add_comment(%L, %L)', d, 'A thoughtful note on this post, D.'));        -- 3
  perform pg_temp.run('a001', format('select public.app_repost(%L)', d));                                                       -- 5
  perform pg_temp.run('a001', format('select public.app_record_share(%L, %L)', d, 'copy_link'));                                -- 5
  if pg_temp.pts('a001') <> 'like:1:recognized,save:2:recognized,meaningful_comment:15:recognized:clique,repost:25:recognized:clique,external_share:25:recognized:clique,'
                            'like:1:recognized,save:2:recognized,meaningful_comment:3:recognized,repost:5:recognized,external_share:5:recognized' then
    raise exception 'FAIL: schedule and Clique: %', pg_temp.pts('a001');
  end if;
  if exists (select 1 from sim.points_ledger where member_id = pg_temp.g('a001') and (rule_version <> 'gam2-v1' or redeemable)) then
    raise exception 'FAIL: schedule: an award is not a gam2-v1 recognition award';
  end if;
  r := pg_temp.call('a001', format('select public.app_latest_award(%L, %L)', p, 'repost'));
  if r <> '{"status": "recognized", "points": 25, "clique": true}'::jsonb then
    raise exception 'FAIL: Clique: latest award %', r;
  end if;
  r := pg_temp.call('a001', format('select public.app_latest_award(%L, %L)', d, 'save'));
  if r <> '{"status": "recognized", "points": 2, "clique": false}'::jsonb then
    raise exception 'FAIL: general: latest award %', r;
  end if;
  raise notice 'PASS: schedule: like 1, save 2, meaningful comment 3, repost 5, share 5; 5x (15, 25, 25) only once the author has been in the member''s Clique for 24 hours; repeated reposts and shares award once';
end $$;
-- Removed from the Clique: general points again.
insert into social.posts (id, author_id, body) values (pg_temp.g('9c02'), pg_temp.g('c001'), 'C post after removal');
do $$
begin
  perform pg_temp.run('a001', format('select public.app_clique_remove(%L)', pg_temp.g('c001')));
  perform pg_temp.run('a001', format('select public.app_save(%L)', pg_temp.g('9c02')));
  if (select points || ':' || clique from sim.points_ledger where member_id = pg_temp.g('a001') and post_id = pg_temp.g('9c02')) <> '2:false' then
    raise exception 'FAIL: Clique: the multiplier applied after removal';
  end if;
  raise notice 'PASS: Clique: the multiplier stops when the author leaves the member''s Clique';
end $$;

-- ---------------------------------------------------------------------------
-- 4. Limits: at most 10 awarded interactions a day from one member on one author's posts; likes 50 a day.
-- C already has 7 posts, D 1 live; more posts by other creators (the database, as the app would).
insert into social.posts (id, author_id, body)
select ('00000000-0000-4000-8000-0ca0c0' || lpad(to_hex(i), 6, '0'))::uuid, pg_temp.g(case when i < 30 then 'd001' else 'e001' end), 'Post ' || i
from generate_series(1, 60) i;
do $$
declare i integer; n integer;
begin
  -- A had 5 awarded interactions on D's posts today; 20 more likes on D's posts award only 5.
  for i in 1 .. 20 loop
    perform pg_temp.run('a001', format('select public.app_like(%L)', ('00000000-0000-4000-8000-0ca0c0' || lpad(to_hex(i), 6, '0'))::uuid));
  end loop;
  n := (select count(*) from sim.points_ledger where member_id = pg_temp.g('a001') and creator_id = pg_temp.g('d001') and reverses is null);
  if n <> 10 then
    raise exception 'FAIL: per-pair limit: % awarded interactions on D''s posts', n;
  end if;
  -- Likes on R's posts (a different author): the per-pair limit again caps at 10, the like limit is not yet reached.
  for i in 30 .. 60 loop
    perform pg_temp.run('a001', format('select public.app_like(%L)', ('00000000-0000-4000-8000-0ca0c0' || lpad(to_hex(i), 6, '0'))::uuid));
  end loop;
  n := (select count(*) from sim.points_ledger where member_id = pg_temp.g('a001') and creator_id = pg_temp.g('e001'));
  if n <> 10 then
    raise exception 'FAIL: per-pair limit: % awarded likes on R''s posts', n;
  end if;
  raise notice 'PASS: per-pair limit: at most 10 awarded interactions a day from one member on one author''s posts';
end $$;
-- The like limit (50 a day), with many authors: T and the three referral members post 15 each.
insert into social.posts (id, author_id, body)
select ('00000000-0000-4000-8000-0ca0c1' || lpad(to_hex(a * 100 + i), 6, '0'))::uuid,
       pg_temp.g((array['7001', 'e002', 'e003', 'f001', 'c001'])[a]), 'Like-limit post ' || a || '-' || i
from generate_series(1, 5) a, generate_series(1, 10) i;
do $$
declare a integer; i integer; n integer;
begin
  for a in 1 .. 5 loop
    for i in 1 .. 10 loop
      perform pg_temp.run('a001', format('select public.app_like(%L)', ('00000000-0000-4000-8000-0ca0c1' || lpad(to_hex(a * 100 + i), 6, '0'))::uuid));
    end loop;
  end loop;
  n := (select count(*) from sim.points_ledger where member_id = pg_temp.g('a001') and action = 'like' and reverses is null);
  if n <> 50 then
    raise exception 'FAIL: like daily limit: % likes awarded', n;
  end if;
  raise notice 'PASS: likes: at most 50 awarded a day';
end $$;

-- ---------------------------------------------------------------------------
-- 5. Qualified referrals: the reward-eligible award is unchanged; 20 recognition on the founder's approval only.
insert into ops.registrations (user_id, kind, referrer_id, cohort, account_created_at) values
  (pg_temp.g('e002'), 'referral', pg_temp.g('e001'), 'fan', now()),
  (pg_temp.g('e003'), 'referral', pg_temp.g('e001'), 'fan', now()),
  (pg_temp.g('b001'), 'referral', pg_temp.g('e001'), 'fan', now());
do $$
declare s0 bigint := pg_temp.score('e001'); a1 bigint; a2 bigint; r jsonb;
begin
  r := pg_temp.call('e001', 'select public.app_my_referral_journey()');
  if r <> '{"registered": 3, "email_verified": 3, "pending_qualification": 3, "qualified_pending_review": 0, "points_awarded": 0, "rejected": 0}'::jsonb then
    raise exception 'FAIL: referral journey before: %', r;
  end if;
  perform pg_temp.run('e002', format('select public.app_follow(%L, %L)', pg_temp.g('c001'), 'profile'));
  perform pg_temp.run('e003', format('select public.app_follow(%L, %L)', pg_temp.g('d001'), 'profile'));
  select id into a1 from sim.points_ledger where source_key = 'referral:' || pg_temp.g('e002');
  select id into a2 from sim.points_ledger where source_key = 'referral:' || pg_temp.g('e003');
  if a1 is null or a2 is null
     or (select points || ':' || redeemable || ':' || status from sim.points_ledger where id = a1) <> '100:true:pending_review' then
    raise exception 'FAIL: referral: the reward-eligible award changed: %', pg_temp.pts('e001');
  end if;
  if pg_temp.score('e001') <> s0 or exists (select 1 from sim.points_ledger where action = 'qualified_referral_recognition' and member_id = pg_temp.g('e001')) then
    raise exception 'FAIL: referral: recognition before the founder''s review';
  end if;
  r := pg_temp.call('e001', 'select public.app_my_referral_journey()');
  if (r ->> 'qualified_pending_review')::int <> 2 or (r ->> 'pending_qualification')::int <> 1 then
    raise exception 'FAIL: referral journey pending: %', r;
  end if;
  perform pg_temp.run('f001', format('select public.app_founder_review_referral(%s, true)', a1));
  perform pg_temp.run('f001', format('select public.app_founder_review_referral(%s, false)', a2));
  if (select count(*) from sim.points_ledger where action = 'qualified_referral_recognition' and member_id = pg_temp.g('e001')) <> 1
     or (select points || ':' || redeemable || ':' || status || ':' || rule_version from sim.points_ledger
         where source_key = 'referral-recognition:' || a1) <> '20:false:recognized:gam2-v1'
     or pg_temp.score('e001') <> s0 + 20 then
    raise exception 'FAIL: referral: recognition on approval: %', pg_temp.pts('e001');
  end if;
  -- The reward-eligible points are not in the score, and their states are unchanged.
  if sim.award_state(a1) <> 'approved' or sim.award_state(a2) <> 'rejected'
     or (select coalesce(sum(points), 0) from sim.outstanding() where member_id = pg_temp.g('e001')) <> 100 then
    raise exception 'FAIL: referral: the reward-eligible states changed';
  end if;
  r := pg_temp.call('e001', 'select public.app_my_referral_journey()');
  if r <> '{"registered": 3, "email_verified": 3, "pending_qualification": 1, "qualified_pending_review": 0, "points_awarded": 1, "rejected": 1}'::jsonb then
    raise exception 'FAIL: referral journey after review: %', r;
  end if;
  if r::text ~ '[0-9a-f]{8}-[0-9a-f]{4}' then
    raise exception 'FAIL: referral journey: identities returned';
  end if;
  -- A settlement of the reward-eligible points never reduces the score.
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, reverses)
  values (pg_temp.g('e001'), 'qualified_referral', -100, true, 'settled', 'gam2-v1', 'settle-test:' || a1, a1);
  if pg_temp.score('e001') <> s0 + 20 then
    raise exception 'FAIL: score: a settlement reduced it';
  end if;
  raise notice 'PASS: referral: the 100 reward-eligible award and its review are unchanged and outside the score; 20 recognition only when the founder approves, never on rejection; settlement never reduces the score; the journey is counts only';
end $$;
-- A reversal of an approved referral (correction) reverses its recognition too.
do $$
declare a1 bigint := (select id from sim.points_ledger where source_key = 'referral:' || pg_temp.g('e002'));
begin
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, reverses)
  values (pg_temp.g('e001'), 'qualified_referral', -100, true, 'reversal', 'gam2-v1', 'correction-test:' || a1, a1);
  if sim.award_state((select id from sim.points_ledger where source_key = 'referral-recognition:' || a1)) <> 'reversal' then
    raise exception 'FAIL: referral: the recognition was not reversed with the referral';
  end if;
  raise notice 'PASS: referral: reversing the referral reverses its recognition (an auditable row)';
end $$;

-- ---------------------------------------------------------------------------
-- 6. The API: progress, schedule, another member's score, the founder's overview.
do $$
declare r jsonb; s bigint := pg_temp.score('a001');
begin
  r := pg_temp.call('a001', 'select public.app_connection_progress()');
  if (r ->> 'score')::bigint <> s or (r ->> 'today')::bigint <> s or (r ->> 'level')::int <> 2 or r ->> 'level_name' <> 'Connector'
     or (r ->> 'next_level')::int <> 3 or r ->> 'next_name' <> 'Contributor' or (r ->> 'next_threshold')::int <> 500
     or (r ->> 'remaining')::int <> 500 - s or (r ->> 'progress_pct')::int <> ((s - 100) * 100 / 400)::int
     or (r ->> 'qualification_target')::int <> 2500 or (r ->> 'clique_multiplier')::int <> 5
     or jsonb_array_length(r -> 'levels') <> 6 or r -> 'levels' -> 5 <> '{"level": 6, "name": "Champion", "threshold": 25000}'::jsonb then
    raise exception 'FAIL: progress: % (score %)', r, s;
  end if;
  r := pg_temp.call('d001', 'select public.app_connection_progress()');
  if (r ->> 'level')::int <> 1 or r ->> 'level_name' <> 'Member' or (r ->> 'next_threshold')::int <> 100 then
    raise exception 'FAIL: progress at level 1: %', r;
  end if;
  r := pg_temp.call('a001', 'select public.app_points_schedule()');
  if r <> '[{"label": "Like", "action": "like", "clique": 5, "general": 1, "daily_limit": 50},
           {"label": "Save", "action": "save", "clique": 10, "general": 2, "daily_limit": 20},
           {"label": "Meaningful comment", "action": "meaningful_comment", "clique": 15, "general": 3, "daily_limit": 20},
           {"label": "Repost", "action": "repost", "clique": 25, "general": 5, "daily_limit": 10},
           {"label": "External share", "action": "external_share", "clique": 25, "general": 5, "daily_limit": 10},
           {"label": "Original post", "action": "original_post", "clique": null, "general": 10, "daily_limit": 5},
           {"label": "Qualified referral", "action": "qualified_referral", "clique": null, "general": 20, "daily_limit": 5}]'::jsonb then
    raise exception 'FAIL: schedule: %', r;
  end if;
  if coalesce(pg_temp.call('a001', format('select public.app_latest_award(%L, %L)', pg_temp.g('9d01'), 'follow')) ->> 'error', '') !~ 'invalid_request' then
    raise exception 'FAIL: latest award: an unknown action was accepted';
  end if;
  if (pg_temp.call('d001', format('select public.app_latest_award(%L, %L)', pg_temp.g('9d01'), 'like')) ->> 'status') <> 'none' then
    raise exception 'FAIL: latest award: another member''s award was shown';
  end if;
  raise notice 'PASS: API: progress (score, today, level, next, remaining, progress, display-only target, multiplier, levels), the schedule, and only the caller''s own server-confirmed awards';
end $$;
-- Another member's score: off by default, then members only, never visitors, nothing financial.
do $$
declare r jsonb;
begin
  if pg_temp.call('d001', format('select public.app_member_connection(%L)', pg_temp.g('a001'))) <> 'null'::jsonb then
    raise exception 'FAIL: profile scores: shown while the switch is off';
  end if;
  perform pg_temp.run('f001', 'select public.app_founder_set_switch(''profile_scores'', true, ''connection test'')');
  r := pg_temp.call('d001', format('select public.app_member_connection(%L)', pg_temp.g('a001')));
  if (r ->> 'score')::bigint <> pg_temp.score('a001') or (r ->> 'level')::int <> 2
     or (select array_agg(k order by k) from jsonb_object_keys(r) k) <> array['level', 'level_name', 'next_threshold', 'progress_pct', 'score'] then
    raise exception 'FAIL: profile scores: %', r;
  end if;
  if pg_temp.call('d001', format('select public.app_member_connection(%L)', pg_temp.g('b001'))) <> 'null'::jsonb then
    raise exception 'FAIL: profile scores: an account without membership was shown';
  end if;
  perform pg_temp.run('d001', format('select public.app_block(%L)', pg_temp.g('a001')));
  if pg_temp.call('d001', format('select public.app_member_connection(%L)', pg_temp.g('a001'))) <> 'null'::jsonb
     or pg_temp.call('a001', format('select public.app_member_connection(%L)', pg_temp.g('d001'))) <> 'null'::jsonb then
    raise exception 'FAIL: profile scores: shown across a block';
  end if;
  if coalesce(pg_temp.call('anon', format('select public.app_member_connection(%L)', pg_temp.g('a001'))) ->> 'error', '') !~ 'permission denied'
     or coalesce(pg_temp.call('anon', 'select public.app_connection_progress()') ->> 'error', '') !~ 'permission denied' then
    raise exception 'FAIL: profile scores: a visitor could call them';
  end if;
  if pg_temp.call('b001', format('select public.app_member_connection(%L)', pg_temp.g('c001'))) ->> 'error' is null then
    raise exception 'FAIL: profile scores: an account without membership could read them';
  end if;
  perform pg_temp.run('f001', 'select public.app_founder_set_switch(''profile_scores'', false, ''connection test done'')');
  raise notice 'PASS: profile scores: off by default; when on, signed-in members see only score and level of visible active members; never visitors, never across a block';
end $$;
-- The founder's overview: aggregates, testers excluded, founder only.
do $$
declare r jsonb;
begin
  perform pg_temp.run('c001', format('select public.app_like(%L)', ('00000000-0000-4000-8000-0ca0c1' || lpad(to_hex(110), 6, '0'))::uuid));
  insert into social.posts (author_id, body) values (pg_temp.g('7001'), 'Tester post');
  r := pg_temp.call('f001', 'select public.app_founder_connection_overview()');
  if r ->> 'error' is not null or r ->> 'rule_version' <> 'gam2-v1' or (r #>> '{settings,clique_min_age_hours}')::int <> 24
     or (r #>> '{settings,pair_daily_cap}')::int <> 10 or (r #>> '{settings,profile_scores}')::boolean then
    raise exception 'FAIL: founder overview: %', r;
  end if;
  if (select (x ->> 'awards')::int from jsonb_array_elements(r -> 'actions') x where x ->> 'action' = 'original_post')
     <> (select count(*) from sim.points_ledger l where l.action = 'original_post' and l.reverses is null
         and not exists (select 1 from ops.member_access a where a.user_id = l.member_id and a.cohort = 'tester')) then
    raise exception 'FAIL: founder overview: original posts are not counted without testers';
  end if;
  if (select sum((x ->> 'members')::int) from jsonb_array_elements(r -> 'levels') x)
     <> (select count(*) from ops.member_access where status = 'active' and (expires_at is null or expires_at > now()) and cohort not in ('tester', 'founder')) then
    raise exception 'FAIL: founder overview: the level distribution does not cover active members (testers and the founder excluded)';
  end if;
  if r::text ~ '[0-9a-f]{8}-[0-9a-f]{4}' then
    raise exception 'FAIL: founder overview: identities returned';
  end if;
  if coalesce(pg_temp.call('a001', 'select public.app_founder_connection_overview()') ->> 'error', '') !~ 'not_founder' then
    raise exception 'FAIL: founder overview: a member could read it';
  end if;
  raise notice 'PASS: founder overview: recognition by action and members by level, aggregates only, testers excluded, founder only';
end $$;

-- ---------------------------------------------------------------------------
-- 7. The qualification target and levels unlock nothing financial.
do $$
declare q bigint := (select count(*) from sim.qualifications); r jsonb;
begin
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key)
  values (pg_temp.g('d001'), 'own_audience_referral', 3000, false, 'recognized', 'gam2-v1', 'cp-test:big');
  r := pg_temp.call('d001', 'select public.app_connection_progress()');
  if (r ->> 'level')::int <> 4 or r ->> 'level_name' <> 'Influencer' or (r ->> 'score')::bigint < 2500 then
    raise exception 'FAIL: levels: %', r;
  end if;
  perform sim.check_qualification(pg_temp.g('d001'), 'consumer');
  perform sim.check_qualification(pg_temp.g('d001'), 'creator');
  if (select count(*) from sim.qualifications) <> q
     or exists (select 1 from sim.creator_share_states c join sim.revenue_entries e on e.id = c.revenue_entry_id where e.creator_id = pg_temp.g('d001'))
     or exists (select 1 from sim.allocation_states where member_id = pg_temp.g('d001')) then
    raise exception 'FAIL: a score above the qualification target changed a qualification or a financial state';
  end if;
  raise notice 'PASS: a score past the 2500 target shows level 4 and changes no qualification or financial state';
end $$;

-- ---------------------------------------------------------------------------
-- 8. Ledger: append-only, every row with its rule version; the rules are append-only too.
do $$
begin
  if not (select bool_and(rule_version is not null) from sim.points_ledger) then
    raise exception 'FAIL: a ledger row has no rule version';
  end if;
  begin
    update sim.connection_rules set pair_daily_cap = 1000;
    raise exception 'FAIL: the connection rules could be edited';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    update sim.points_ledger set points = 999 where member_id = pg_temp.g('a001');
    raise exception 'FAIL: the ledger could be edited';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  raise notice 'PASS: ledger and connection rules stay append-only; every row names its rule version';
end $$;

-- Under the earlier version nothing new is awarded (likes 0, no post or recognition rules, no Clique).
update sim.reward_settings set rule_version = 'd6-v1' where id;
insert into social.posts (id, author_id, body) values (pg_temp.g('9c09'), pg_temp.g('c001'), 'C post under d6-v1');
do $$
begin
  perform pg_temp.run('e002', format('select public.app_like(%L)', pg_temp.g('9c09')));
  if exists (select 1 from sim.points_ledger where post_id = pg_temp.g('9c09')) then
    raise exception 'FAIL: d6-v1: a like or post earned points';
  end if;
  raise notice 'PASS: d6-v1 behaves as before (no like or post points)';
end $$;
update sim.reward_settings set rule_version = 'gam2-v1' where id;
