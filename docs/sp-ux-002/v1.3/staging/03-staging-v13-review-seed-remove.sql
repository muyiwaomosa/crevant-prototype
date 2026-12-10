-- STAGING ONLY. Removes what 02-staging-v13-review-seed.sql made on Staging (crevant-staging, kpudeppgokpjhvaqrprn).
-- Paste the whole file into the Supabase SQL editor of the Staging project and press Run. One transaction; running it
-- again changes nothing. Works with the v1.3 switches on or off. Test accounts only: every change is to a staging
-- review fixture account, and before committing it proves no genuine member changed.
--
-- In order:
--   1. The recognition award on the fixture supporter's item is reversed through the normal reversal path
--      (sim.reverse: a reversal entry, nothing edited; recorded in sim.recognition_events, as
--      sim.feedback_recognition_reverse does), and the item goes back to verified, recorded as the founder's. The
--      award record, its reversal and that one item stay (both are append-only history; the item is marked test data).
--   2. The other review feedback items are deleted.
--   3. The 30 review posts are deleted by their fixture creators (app_delete_post, as a member deletes a post).
--   4. The supporter's follows and Clique places that the seed made (c01 to c04, recorded with the source
--      'discover'), and the four My Interests topics the seed chose, are removed.
--   5. Every fixture account's Champions opt-in is removed; the Champions totals are refreshed.
--   6. @review_fixture_new is deleted as an account deletion is (the simulated balance closure, then the auth.users
--      cascade with the deletion register), exactly as the staging review fixture's own remove does.
-- The fixture accounts themselves stay (remove them with GitHub Actions, "Staging review fixture", mode remove).
begin;
set local lock_timeout = '10s';
set local statement_timeout = '300s';

do $$
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused, nothing changed: this is the member Production database (env_identity.marker); this file is for Staging only';
  end if;
  if pg_catalog.to_regclass('supabase_migrations.schema_migrations') is null
     or (select count(*) from supabase_migrations.schema_migrations s where s.version in
         ('20270126000000', '20270126100000', '20270126300000', '20270126400000', '20270126500000', '20270126600000')) <> 6 then
    raise exception 'refused, nothing changed: the six v1.3 migrations are not all applied here; this is not the Staging database';
  end if;
  if (select count(*) from ops.member_access where cohort = 'founder') <> 1
     or (select s.founder_user_id from ops.member_launch_settings s where s.id)
        is distinct from (select a.user_id from ops.member_access a where a.cohort = 'founder') then
    raise exception 'refused, nothing changed: expected exactly one founder account here, the launch founder';
  end if;
  if not pg_catalog.has_function_privilege('sim.reverse(text, text)', 'execute') then
    raise exception 'refused, nothing changed: the connection is not the database owner (use the SQL editor of the Staging project)';
  end if;
  perform pg_catalog.set_config('v13.founder', (select a.user_id::text from ops.member_access a where a.cohort = 'founder'), true);
end $$;

-- The same test-account check as 02.
create function pg_temp.v13_fixture(p_id uuid) returns boolean language sql stable as $$
  select exists (
    select 1 from auth.users u
    join ops.member_access a on a.user_id = u.id and a.cohort = 'tester' and a.updated_by = 'staging-review-fixture'
    left join public.profiles p on p.id = u.id
    where u.id = p_id and u.raw_user_meta_data ->> 'staging_review_fixture' = 'true'
      and (lower(u.email) ~ '^review-fixture-(creator|referral)-[0-9]+@staging-fixture\.invalid$'
           or p.username = 'review_fixture_supporter'
           or (u.raw_user_meta_data ->> 'staging_v13_review' = 'true' and lower(u.email) ~ '\+v13new@')))
    and p_id is distinct from (select s.founder_user_id from ops.member_launch_settings s where s.id)
    and not exists (select 1 from ops.admins x where x.user_id = p_id) $$;
create function pg_temp.v13_as(p_member uuid, p_sql text) returns void language plpgsql as $$
begin
  if not pg_temp.v13_fixture(p_member) then
    raise exception 'refused: % is not a staging review fixture account; nothing was changed', p_member;
  end if;
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', p_member, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_sql;
  reset role;
  perform pg_catalog.set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.v13_genuine() returns text language sql stable as $$
  with g as (select u.id from auth.users u where coalesce(u.raw_user_meta_data ->> 'staging_review_fixture', '') <> 'true')
  select pg_catalog.md5(pg_catalog.concat_ws('|',
    (select pg_catalog.string_agg(row(l.*)::text, ',' order by l.id) from sim.points_ledger l where l.member_id in (select id from g)),
    (select pg_catalog.string_agg(row(l.*)::text, ',' order by l.id) from sim.loyalty_ledger l where l.member_id in (select id from g)),
    (select pg_catalog.string_agg(row(a.*)::text, ',' order by a.user_id) from ops.member_access a where a.user_id in (select id from g)),
    (select pg_catalog.string_agg(row(p.*)::text, ',' order by p.id) from ops.policy_acceptances p where p.user_id in (select id from g)),
    (select pg_catalog.string_agg(row(x.*)::text, ',' order by x::text) from sim.qualifications x where x.member_id in (select id from g)),
    (select pg_catalog.string_agg(row(r.*)::text, ',' order by r.id) from sim.recognition_awards r where r.member_id in (select id from g)),
    (select pg_catalog.string_agg(sim.eligible_member(g.id)::text || sim.in_good_standing(g.id)::text
                                  || coalesce(sim.earnings_summary(g.id)::text, ''), ',' order by g.id) from g),
    (select pg_catalog.string_agg(row(r.*)::text, ',' order by r.version, r.action) from sim.point_rules r),
    (select row(s.*)::text from sim.reward_settings s where s.id),
    (select pg_catalog.string_agg(row(v.*)::text, ',' order by v.id) from sim.goal_versions v),
    (select pg_catalog.string_agg(row(r.*)::text, ',' order by r::text) from ops.policy_requirements r))) $$;
select set_config('v13.genuine_before', pg_temp.v13_genuine(), true) is not null as genuine_members_fingerprinted;

do $$
declare
  v_founder uuid := pg_catalog.current_setting('v13.founder')::uuid;
  v_s uuid := (select u.id from auth.users u join public.profiles p on p.id = u.id and p.username = 'review_fixture_supporter'
               where pg_temp.v13_fixture(u.id));
  a record;
  r record;
  e jsonb;
  v_key text;
  v_recognition integer;
  v_eligible integer;
  n_posts integer := 0;
  n_feedback integer;
  n_new integer := 0;
begin
  -- 1. The recognition, reversed through the normal path.
  for a in select w.id, w.feedback_id from sim.recognition_awards w
           join ops.feedback f on f.id = w.feedback_id
           where pg_temp.v13_fixture(w.member_id) and pg_temp.v13_fixture(f.submitter_id)
             and f.body ~ '\(Staging review, test data, ref [0-9a-f]{4}\)$' loop
    if sim.feedback_recognition_live(a.id) then
      perform sim.reverse('feedback-recognition:' || a.id, 'feedback-recognition-reversed:' || a.id);
      insert into sim.recognition_events (award_id, event, actor_id, reason)
      values (a.id, 'reversed', v_founder, 'Staging v1.3 review seed removed (test data)');
    end if;
    if (select f.status from ops.feedback f where f.id = a.feedback_id) = 'recognised' then
      update ops.feedback set status = 'verified', updated_at = pg_catalog.now() where id = a.feedback_id;
      insert into ops.feedback_actions (feedback_id, actor_id, actor_label, action, from_status, to_status, detail)
      values (a.feedback_id, v_founder, 'founder', 'status_changed', 'recognised', 'verified',
              'Recognition award ' || a.id || ' reversed (Staging review seed removed, test account)');
    end if;
  end loop;
  -- 2. The other review feedback items.
  delete from ops.feedback f
  where pg_temp.v13_fixture(f.submitter_id) and f.body ~ '\(Staging review, test data, ref [0-9a-f]{4}\)$'
    and not exists (select 1 from sim.recognition_awards w where w.feedback_id = f.id);
  get diagnostics n_feedback = row_count;
  -- 3. The review posts, deleted by their creators.
  for r in select s.id, s.author_id from social.posts s
           where s.deleted_at is null and s.body like '%(Staging review content, test data.)' and pg_temp.v13_fixture(s.author_id) loop
    perform pg_temp.v13_as(r.author_id, pg_catalog.format('select public.app_delete_post(%L::uuid)', r.id));
    n_posts := n_posts + 1;
  end loop;
  -- 4. The supporter's follows and Clique places made by the seed, and its seed interests.
  if v_s is not null then
    for r in select f.creator_id from social.follows f
             where f.follower_id = v_s and pg_temp.v13_fixture(f.creator_id)
               and (select e2.source from social.follow_events e2 where e2.follower_id = v_s and e2.creator_id = f.creator_id
                    and e2.action = 'followed' order by e2.id desc limit 1) = 'discover' loop
      if exists (select 1 from social.clique_members m where m.fan_id = v_s and m.creator_id = r.creator_id and m.removed_at is null) then
        perform pg_temp.v13_as(v_s, pg_catalog.format('select public.app_clique_remove(%L::uuid)', r.creator_id));
      end if;
      perform pg_temp.v13_as(v_s, pg_catalog.format('select public.app_unfollow(%L::uuid)', r.creator_id));
    end loop;
    delete from social.member_interest_nodes m
    where m.member_id = v_s and m.source = 'member' and m.node_id in ('top.football', 'top.personal_finance', 'top.digital_art', 'top.ai');
  end if;
  -- 5. Champions opt-ins of the fixture accounts.
  delete from social.champion_preferences x where pg_temp.v13_fixture(x.member_id);
  -- 6. The new review member, as an account deletion (the staging review fixture's own remove, for this one account).
  for r in select u.id from auth.users u where u.raw_user_meta_data ->> 'staging_v13_review' = 'true' and pg_temp.v13_fixture(u.id) loop
    e := sim.earnings_summary(r.id);
    select coalesce(sum(l.points) filter (where not l.redeemable), 0), coalesce(sum(l.points) filter (where l.redeemable), 0)
      into v_recognition, v_eligible
    from sim.points_ledger l
    where l.member_id = r.id and l.reverses is null and l.points > 0 and sim.award_state(l.id) in ('recognized', 'pending_review', 'approved');
    for v_key in select l.source_key from sim.points_ledger l
                 where l.member_id = r.id and l.reverses is null and l.points > 0
                   and sim.award_state(l.id) in ('recognized', 'pending_review', 'approved') loop
      perform sim.reverse(v_key, 'account_deleted:' || v_key);
    end loop;
    insert into sim.balance_closures (request_id, reason, recognition_points, eligible_points,
                                      creator_locked_cents, creator_open_cents, creator_settled_cents,
                                      consumer_locked_cents, consumer_open_cents, consumer_settled_cents, closed_by)
    values (null, 'account_deleted', v_recognition, v_eligible,
            (e -> 'creator' ->> 'locked_cents')::bigint,
            (e -> 'creator' ->> 'eligible_cents')::bigint + coalesce((e -> 'creator' ->> 'paused_cents')::bigint, 0),
            (e -> 'creator' ->> 'settled_cents')::bigint,
            (e -> 'consumer' ->> 'locked_cents')::bigint,
            (e -> 'consumer' ->> 'eligible_cents')::bigint + coalesce((e -> 'consumer' ->> 'paused_cents')::bigint, 0),
            (e -> 'consumer' ->> 'settled_cents')::bigint,
            'staging-review-fixture');
    delete from auth.users u where u.id = r.id;
    n_new := n_new + 1;
  end loop;
  perform sim.champions_refresh();
  raise notice 'Removed: % review posts, % feedback items (the recognised one kept, its award reversed), % new review member account(s)',
    n_posts, n_feedback, n_new;
end $$;

do $$
begin
  if pg_temp.v13_genuine() is distinct from pg_catalog.current_setting('v13.genuine_before') then
    raise exception 'FAIL: a genuine member or a rule changed; nothing was changed';
  end if;
end $$;

commit;

select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'review_posts_left', (select count(*) from social.posts s where s.deleted_at is null and s.body like '%(Staging review content, test data.)'),
  'review_feedback_left', (select coalesce(pg_catalog.jsonb_agg(f.status), '[]'::jsonb) from ops.feedback f
                           where f.body ~ '\(Staging review, test data, ref [0-9a-f]{4}\)$'),
  'live_recognition_points_on_test_accounts', (select coalesce(sum(l.points), 0) from sim.points_ledger l
                                               join auth.users u on u.id = l.member_id and u.raw_user_meta_data ->> 'staging_review_fixture' = 'true'
                                               where l.action = 'feedback_recognition'),
  'new_review_member_left', exists (select 1 from auth.users u where u.raw_user_meta_data ->> 'staging_v13_review' = 'true'),
  'champions_opt_ins_of_test_accounts', (select count(*) from social.champion_preferences x join auth.users u on u.id = x.member_id
                                         where u.raw_user_meta_data ->> 'staging_review_fixture' = 'true'),
  'genuine_members_unchanged', true,
  'committed', true
)) as staging_v13_review_seed_removed;
