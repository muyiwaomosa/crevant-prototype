-- TEST ONLY (throwaway databases). The legacy handover (20270116000000),
-- section 7: sim.integrity_scan reads the engagement itself, so its
-- engagement signals keep working once legacy content issuance stops. One
-- transaction, rolled back at the end.
--
-- Proves:
--   * before the handover, on the same seeded data (within the daily limits),
--     the engagement as the legacy rules value it equals the legacy ledger,
--     member by member, creator by creator and action by action (counts and
--     points, Clique points and a verified share included), and the new scan
--     records exactly the flags the earlier implementation (20261230000000,
--     kept below as a fixture that returns its rows) produces:
--     reciprocal_engagement, pair_concentration and repetitive_content;
--   * after the handover, with nothing in the legacy ledger or sim.unrewarded
--     for the new activity, the same suspicious patterns still raise all three
--     flags, with the same thresholds; a quiet pattern below them raises none.
--
--   Members 00000c63: 0011/0012 reciprocal pair, 0021 concentrated on Clique
--   creator 0022, 0023 creator Z, 0031 repeats a comment, 0041 sharer, 0042
--   opener, 0051 video watcher; after the handover 0013/0014, 0024 on 0025,
--   0032, and 0061 below the thresholds.
\set ON_ERROR_STOP on
\o /dev/null

begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000c63' || n)::uuid $$;
create function pg_temp.post(creator text) returns uuid language sql as $$
  insert into social.posts (author_id, body) values (pg_temp.u(creator), 'Integrity post ' || gen_random_uuid()::text) returning id $$;
create function pg_temp.comment(m text, p uuid, body text, ago interval) returns void language sql as $$
  insert into social.comments (post_id, author_id, body, created_at) values (p, pg_temp.u(m), body, now() - ago) $$;
create function pg_temp.set_switch(on_ boolean) returns void language sql as $$
  update ops.feature_switches set enabled = on_, updated_at = now(), updated_by = 'integrity-test' where feature = 'clique_loyalty' $$;
create function pg_temp.mine() returns uuid[] language sql as $$
  select array_agg(pg_temp.u(n)) from unnest(array['0011', '0012', '0013', '0014', '0021', '0022', '0023', '0024', '0025', '0031', '0032',
                                                    '0041', '0042', '0051', '0061']) n $$;
-- Reciprocal pair a and b: each saves three of the other's posts and comments on two more.
create function pg_temp.reciprocal(a text, b text) returns void language plpgsql as $$
declare i integer; p uuid;
begin
  for i in 1..3 loop
    p := pg_temp.post(b); insert into social.saves (member_id, post_id) values (pg_temp.u(a), p);
    p := pg_temp.post(a); insert into social.saves (member_id, post_id) values (pg_temp.u(b), p);
  end loop;
  for i in 1..2 loop
    perform pg_temp.comment(a, pg_temp.post(b), 'A considered reply about your work, number ' || i, interval '0');
    perform pg_temp.comment(b, pg_temp.post(a), 'A considered reply about your work, number ' || i, interval '0');
  end loop;
end $$;
-- Member m concentrated on Clique creator k: three saves and two comments on k (Clique points), one save on Z.
create function pg_temp.concentrated(m text, k text) returns void language plpgsql as $$
declare i integer;
begin
  for i in 1..3 loop
    insert into social.saves (member_id, post_id) values (pg_temp.u(m), pg_temp.post(k));
  end loop;
  for i in 1..2 loop
    perform pg_temp.comment(m, pg_temp.post(k), 'Thank you for this, it helped me today, number ' || i, interval '0');
  end loop;
  insert into social.saves (member_id, post_id) values (pg_temp.u(m), pg_temp.post('0023'));
end $$;
-- Member m posts the same meaningful comment on four of Z's posts, a minute apart (three duplicates).
create function pg_temp.repeater(m text) returns void language plpgsql as $$
declare i integer;
begin
  for i in 1..4 loop
    perform pg_temp.comment(m, pg_temp.post('0023'), 'Great post, follow me back for more great posts', make_interval(mins => 10 - i));
  end loop;
end $$;

-- The earlier implementation (20261230000000), kept as a fixture: its four queries, returning the rows it would record.
create function pg_temp.integrity_scan_legacy() returns table (kind text, member_id uuid, other_id uuid, detail jsonb) language sql as $$
  with f as (select now() - interval '7 days' as v_from)
  select 'reciprocal_engagement', a.member_id, a.creator_id, jsonb_build_object('awards', a.n, 'back', b.n)
  from (select l.member_id, l.creator_id, count(*) as n from sim.points_ledger l, f
        where l.reverses is null and l.points > 0 and l.creator_id is not null and l.created_at >= f.v_from group by 1, 2) a
  join (select l.member_id, l.creator_id, count(*) as n from sim.points_ledger l, f
        where l.reverses is null and l.points > 0 and l.creator_id is not null and l.created_at >= f.v_from group by 1, 2) b
    on b.member_id = a.creator_id and b.creator_id = a.member_id
  where a.n >= 5 and b.n >= 5
  union all
  select 'pair_concentration', x.member_id, x.creator_id, jsonb_build_object('points', x.p, 'of', x.total)
  from (select l.member_id, l.creator_id, sum(l.points) as p, sum(sum(l.points)) over (partition by l.member_id) as total
        from sim.points_ledger l, f where l.reverses is null and l.points > 0 and l.created_at >= f.v_from
          and l.action in ('like', 'save', 'meaningful_comment', 'video_completion', 'repost', 'external_share')
        group by l.member_id, l.creator_id) x
  where x.creator_id is not null and x.p >= 50 and x.p * 2 >= x.total
  union all
  select 'referral_lockstep', r.referrer_id, null::uuid, jsonb_build_object('registrations', max(r.n))
  from (select r.referrer_id, count(*) over (partition by r.referrer_id order by r.claimed_at range between interval '1 hour' preceding and current row) as n
        from ops.registrations r, f where r.kind = 'referral' and r.referrer_id is not null and r.claimed_at >= f.v_from) r
  where r.n >= 3
  group by r.referrer_id
  union all
  select 'repetitive_content', u.member_id, null::uuid, jsonb_build_object('unrewarded', count(*))
  from sim.unrewarded u, f where u.reason in ('duplicate_comment', 'repetitive_post') and u.created_at >= f.v_from
  group by u.member_id having count(*) >= 3
$$;
create function pg_temp.flags(since bigint) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_array(f.kind, f.member_id, f.other_id, f.detail) order by f.kind, f.member_id, f.other_id), '[]')
  from sim.integrity_flags f where f.id > since and f.member_id = any (pg_temp.mine()) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'is-' || n || '@example.test', now(), '{}'
from unnest(array['0011', '0012', '0013', '0014', '0021', '0022', '0023', '0024', '0025', '0031', '0032', '0041', '0042', '0051', '0061']) n;
reset role;
update public.profiles p set username = 'is_' || n, display_name = 'Is ' || n
from unnest(array['0011', '0012', '0013', '0014', '0021', '0022', '0023', '0024', '0025', '0031', '0032', '0041', '0042', '0051', '0061']) n
where p.id = pg_temp.u(n);
select ops.grant_member_access(pg_temp.u(n), 'fan', 'is-test')
from unnest(array['0011', '0012', '0013', '0014', '0021', '0022', '0023', '0024', '0025', '0031', '0032', '0041', '0042', '0051', '0061']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test'
from unnest(array['0011', '0012', '0013', '0014', '0021', '0022', '0023', '0024', '0025', '0031', '0032', '0041', '0042', '0051', '0061']) n
on conflict do nothing;
-- 0021 has had 0022 in their Clique for two days, 0024 has had 0025 (the legacy Clique multiplier applies).
insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u(f), pg_temp.u(c), now() - interval '3 days' from (values ('0021', '0022'), ('0024', '0025')) v(f, c);
insert into social.clique_members (fan_id, creator_id, added_at)
select pg_temp.u(f), pg_temp.u(c), now() - interval '2 days' from (values ('0021', '0022'), ('0024', '0025')) v(f, c);

create temp table c63_mark (since bigint);

-- ---------------------------------------------------------------------------
-- Before the handover: the same data, the same answers.
do $$
declare p uuid; tok uuid := gen_random_uuid(); diff jsonb; old_flags jsonb; new_flags jsonb; since bigint;
begin
  if exists (select 1 from sim.legacy_handover where retired_at is not null) or ops.feature_on('clique_loyalty') then
    raise exception 'FAIL: integrity signals: the handover already happened in this database';
  end if;
  perform pg_temp.reciprocal('0011', '0012');
  perform pg_temp.concentrated('0021', '0022');
  perform pg_temp.repeater('0031');
  -- A verified share: 0042 opens 0041's link to Z's post, then saves it. A plain share click earns nothing (gam2-v1 verifies shares).
  p := pg_temp.post('0023');
  insert into sim.share_links (token, member_id, post_id) values (tok, pg_temp.u('0041'), p);
  insert into sim.share_opens (token, opener_id, opened_at) values (tok, pg_temp.u('0042'), now());
  insert into social.saves (member_id, post_id) values (pg_temp.u('0042'), p);
  insert into social.shares (member_id, post_id, channel) values (pg_temp.u('0041'), pg_temp.post('0023'), 'copy_link');
  -- A video completion, recorded as app_video_session_report records it.
  p := pg_temp.post('0023');
  insert into sim.video_sessions (member_id, post_id, duration_ms, covered, reports, reported_ms, outcome, finished_at)
  values (pg_temp.u('0051'), p, 10000, '[[0, 10000]]', 1, 10000, 'recognized', now());
  perform sim.award(pg_temp.u('0051'), 'video_completion', 'video:' || pg_temp.u('0051') || ':' || p, pg_temp.u('0023'), p);
  -- A like on a post (worth nothing under gam2-v1) and an own post interaction (never counted).
  insert into social.likes (user_id, post_id) values (pg_temp.u('0011'), pg_temp.post('0012'));
  insert into social.saves (member_id, post_id) values (pg_temp.u('0023'), pg_temp.post('0023'));

  if not exists (select 1 from sim.points_ledger where member_id = pg_temp.u('0041') and action = 'external_share' and points > 0)
     or (select count(*) from sim.unrewarded where member_id = pg_temp.u('0031') and reason = 'duplicate_comment') <> 3
     or not exists (select 1 from sim.points_ledger where member_id = pg_temp.u('0021') and clique and points > 0) then
    raise exception 'FAIL: integrity signals: the seeded data did not produce the legacy ledger it should (verified share, duplicates, Clique points)';
  end if;
  if exists (select 1 from sim.unrewarded where member_id = any (pg_temp.mine()) and reason not in ('duplicate_comment')) then
    raise exception 'FAIL: integrity signals: the seeded data reached a daily limit, so the comparison would not be like for like';
  end if;

  -- Interaction by interaction: the engagement as the legacy rules value it equals the legacy ledger.
  select jsonb_agg(x) into diff from (
    (select l.member_id, l.creator_id, l.action, count(*) n, sum(l.points) pts from sim.points_ledger l
     where l.member_id = any (pg_temp.mine()) and l.reverses is null and l.points > 0 and l.created_at >= now() - interval '7 days'
     group by 1, 2, 3
     except
     select i.member_id, i.creator_id, i.action, count(*), sum(i.points) from sim.legacy_notional_interactions(now() - interval '7 days') i
     where i.member_id = any (pg_temp.mine()) group by 1, 2, 3)
    union all
    (select i.member_id, i.creator_id, i.action, count(*), sum(i.points) from sim.legacy_notional_interactions(now() - interval '7 days') i
     where i.member_id = any (pg_temp.mine()) group by 1, 2, 3
     except
     select l.member_id, l.creator_id, l.action, count(*) n, sum(l.points) pts from sim.points_ledger l
     where l.member_id = any (pg_temp.mine()) and l.reverses is null and l.points > 0 and l.created_at >= now() - interval '7 days'
     group by 1, 2, 3)) x;
  if diff is not null then
    raise exception 'FAIL: integrity signals: the engagement valued as the legacy rules value it differs from the legacy ledger: %', diff;
  end if;

  -- The flags: the earlier implementation and the new scan agree.
  select coalesce(jsonb_agg(jsonb_build_array(f.kind, f.member_id, f.other_id, f.detail) order by f.kind, f.member_id, f.other_id), '[]')
  into old_flags from pg_temp.integrity_scan_legacy() f where f.member_id = any (pg_temp.mine());
  since := coalesce((select max(id) from sim.integrity_flags), 0);
  perform sim.integrity_scan();
  new_flags := pg_temp.flags(since);
  if old_flags is distinct from new_flags then
    raise exception 'FAIL: integrity signals: before the handover the new scan differs from the earlier implementation: earlier % new %', old_flags, new_flags;
  end if;
  if (select count(*) from jsonb_array_elements(new_flags) e where e ->> 0 = 'reciprocal_engagement') <> 2
     or not exists (select 1 from jsonb_array_elements(new_flags) e where e ->> 0 = 'pair_concentration' and (e ->> 1)::uuid = pg_temp.u('0021') and (e ->> 2)::uuid = pg_temp.u('0022'))
     or not exists (select 1 from jsonb_array_elements(new_flags) e where e ->> 0 = 'repetitive_content' and (e ->> 1)::uuid = pg_temp.u('0031') and (e -> 3 ->> 'unrewarded')::int = 3) then
    raise exception 'FAIL: integrity signals: the comparison is not meaningful, the seeded patterns did not raise the three flags: %', new_flags;
  end if;
  insert into c63_mark values ((select max(id) from sim.integrity_flags));
  raise notice 'PASS: integrity signals: before the handover the engagement valued as the legacy rules value it equals the legacy ledger (per member, creator and action, Clique points and a verified share included), and the new scan records exactly the flags of the earlier implementation (% flags: reciprocal engagement both ways, pair concentration, repetitive content)', jsonb_array_length(new_flags);
end $$;

-- ---------------------------------------------------------------------------
-- After the handover: nothing in the legacy tables, the same flags all the same.
select pg_temp.set_switch(true);
do $$
declare new_flags jsonb; i integer;
begin
  if not exists (select 1 from sim.legacy_handover where retired_at is not null) then
    raise exception 'FAIL: integrity signals: enabling clique_loyalty did not record the handover';
  end if;
  perform pg_temp.reciprocal('0013', '0014');
  perform pg_temp.concentrated('0024', '0025');
  perform pg_temp.repeater('0032');
  -- Below every threshold: four saves on one creator's posts, worth less than 50.
  for i in 1..4 loop
    insert into social.saves (member_id, post_id) values (pg_temp.u('0061'), pg_temp.post('0023'));
  end loop;
  if exists (select 1 from sim.points_ledger where member_id = any (array[pg_temp.u('0013'), pg_temp.u('0014'), pg_temp.u('0024'), pg_temp.u('0032'), pg_temp.u('0061')]))
     or exists (select 1 from sim.unrewarded where member_id = any (array[pg_temp.u('0013'), pg_temp.u('0014'), pg_temp.u('0024'), pg_temp.u('0032'), pg_temp.u('0061')])) then
    raise exception 'FAIL: integrity signals: after the handover the legacy engine recorded the new activity';
  end if;
  perform sim.integrity_scan();
  new_flags := pg_temp.flags((select since from c63_mark));
  if not exists (select 1 from jsonb_array_elements(new_flags) e where e ->> 0 = 'reciprocal_engagement' and (e ->> 1)::uuid = pg_temp.u('0013') and (e ->> 2)::uuid = pg_temp.u('0014'))
     or not exists (select 1 from jsonb_array_elements(new_flags) e where e ->> 0 = 'reciprocal_engagement' and (e ->> 1)::uuid = pg_temp.u('0014') and (e ->> 2)::uuid = pg_temp.u('0013'))
     or not exists (select 1 from jsonb_array_elements(new_flags) e where e ->> 0 = 'pair_concentration' and (e ->> 1)::uuid = pg_temp.u('0024') and (e ->> 2)::uuid = pg_temp.u('0025'))
     or not exists (select 1 from jsonb_array_elements(new_flags) e where e ->> 0 = 'repetitive_content' and (e ->> 1)::uuid = pg_temp.u('0032') and (e -> 3 ->> 'unrewarded')::int = 3) then
    raise exception 'FAIL: integrity signals: after the handover the suspicious patterns did not raise the three flags: %', new_flags;
  end if;
  if exists (select 1 from jsonb_array_elements(new_flags) e where (e ->> 1)::uuid = pg_temp.u('0061')) then
    raise exception 'FAIL: integrity signals: a pattern below the thresholds raised a flag after the handover';
  end if;
  raise notice 'PASS: integrity signals: after the handover, with nothing in the legacy ledger or sim.unrewarded for the new activity, reciprocal engagement (both ways), pair concentration and repetitive content still raise their flags with the same thresholds; a pattern below them raises none';
end $$;

rollback;
\o
