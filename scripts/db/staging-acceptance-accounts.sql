-- STAGING ONLY. The test accounts the hosted browser acceptance signs in with (e2e/hosted/sp-act-001.hosted.cjs),
-- seeded at the start of a run and removed at its end by the workflow "Staging acceptance" (suite browser). Run:
--   STAGING_FOUNDER_ACCOUNT_ID=... STAGING_ACCEPTANCE_PASSWORD=... psql "$STAGING_DB_URL" -X -q -v mode=seed   -f scripts/db/staging-acceptance-accounts.sql
--   STAGING_FOUNDER_ACCOUNT_ID=...                                 psql "$STAGING_DB_URL" -X -q -v mode=remove -f scripts/db/staging-acceptance-accounts.sql
--
-- seed (one transaction, committed only if the launch gate ends exactly as it began), all on the reserved .invalid
-- domain (never deliverable), marked {"staging_acceptance": true}, members only of the 'tester' cohort (excluded from
-- the North Star, activation and the scorecards), made by scripts/db/staging-acceptance/accounts-lib.sql:
--   acceptance-creator@      signs in; a member with a profile (acceptance_creator) and one post; 4 followers who saw
--                            it (below the 5 creator insights need, row 26); its referral link used once (row 22)
--   acceptance-follower-1..4@  never sign in (banned in Auth); members who follow the creator and saw its post;
--                            follower 1 joined through the creator's referral link
--   acceptance-fresh-desktop@, acceptance-fresh-mobile@  sign in; members, 18+ confirmed, never onboarded (no username
--                            yet, no interests, no follows): first run, posting and education moments (rows 9 to 13, 20, 21)
--   acceptance-unconfirmed@  has a password but never confirmed its email, not a member (row 5)
--   acceptance-sample@       never signs in; a Splitpost-managed sample creator (acceptance_sample), never a member,
--                            provisioned by ops.provision_sample_creator for the first content subject with no active
--                            sample creator, with one approved post queued (ops.sample_queue_add) and published at once
--                            as the publishing worker publishes one row (ops.sample_publish_one), whether the sample
--                            queue is paused or not and without touching any other queued post (row 19). When every
--                            subject already has an active sample creator it is not made and no real one is touched;
--                            row 19 then reads a real sample creator's profile and post, read only
-- Every account that signs in uses the one password given in STAGING_ACCEPTANCE_PASSWORD (or -v password): a random
-- one made for each run and masked by the workflow. It is stored only as a bcrypt hash and never printed. seed refuses
-- if any acceptance account is already there (remove first).
--
-- remove (one transaction): every account marked as acceptance data on @staging-acceptance.invalid is deleted with
-- everything it made, after the same simulated balance closure as a founder account deletion (as the review fixture
-- does); it refuses, changing nothing, if a marked account holds any membership but a tester one given by
-- 'staging-acceptance'. Idempotent: with none there it changes nothing. The sample creator goes with its account (its
-- registry row, queue row and post cascade); the append-only sample records (ops.sample_actions: provisioned and
-- batch_loaded; ops.sample_publish_log: one published attempt) are kept, as they are for every sample account, by design.
--
-- Refuses, changing nothing: member Production (env_identity.marker), and a database whose launch founder is not
-- STAGING_FOUNDER_ACCOUNT_ID (the staging founder, a staging environment secret).
\set ON_ERROR_STOP on
\set VERBOSITY terse
\set SHOW_CONTEXT never
\pset footer off
\set embedded 1

\if :{?mode}
\else
  \set mode ''
\endif
\getenv sa_founder STAGING_FOUNDER_ACCOUNT_ID
\if :{?sa_founder}
\else
  \set sa_founder ''
\endif
\if :{?password}
  \set sa_password :password
  \unset password
\else
  \getenv sa_password STAGING_ACCEPTANCE_PASSWORD
\endif
\if :{?sa_password}
\else
  \set sa_password ''
\endif

begin;
set local lock_timeout = '10s';
set local statement_timeout = '120s';
select set_config('sa.mode', :'mode', true) is not null as mode_set,
       set_config('sa.founder', lower(btrim(:'sa_founder')), true) is not null as founder_set,
       set_config('sa.password_given', (char_length(:'sa_password') >= 16)::text, true) is not null as password_checked \gset

do $$
declare
  v_founder text := current_setting('sa.founder');
begin
  if current_setting('sa.mode') not in ('seed', 'remove') then
    raise exception 'refused: set -v mode=seed or -v mode=remove';
  end if;
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); acceptance accounts are for staging only';
  end if;
  if v_founder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id = v_founder::uuid) then
    raise exception 'refused: this database''s launch founder is not the staging founder account (STAGING_FOUNDER_ACCOUNT_ID); acceptance accounts are for staging only';
  end if;
  -- A marked account that is not ours to remove.
  if exists (select 1 from auth.users u join ops.member_access a on a.user_id = u.id
             where u.raw_user_meta_data ->> 'staging_acceptance' = 'true'
               and (a.cohort <> 'tester' or a.updated_by <> 'staging-acceptance')) then
    raise exception 'refused: an account marked as acceptance data holds a membership the acceptance did not give; nothing was changed';
  end if;
  if current_setting('sa.mode') = 'seed' then
    if current_setting('sa.password_given') <> 'true' then
      raise exception 'refused: give the run''s password (STAGING_ACCEPTANCE_PASSWORD, at least 16 characters)';
    end if;
    if exists (select 1 from auth.users u where u.email like '%@staging-acceptance.invalid'
               or u.raw_user_meta_data ->> 'staging_acceptance' = 'true') then
      raise exception 'refused: acceptance accounts are already here; remove them first (-v mode=remove)';
    end if;
    if not pg_catalog.has_function_privilege('ops.set_external_access(text, boolean, text)', 'execute') then
      raise exception 'refused: the connection is not the database owner';
    end if;
  end if;
end $$;
select set_config('sa.gate_open', (select s.external_access_approved::text from ops.member_launch_settings s where s.id), true) as gate_open_at_start \gset

\ir staging-acceptance/accounts-lib.sql

-- The password, hashed (bcrypt, as Auth stores it) and then forgotten by psql.
select set_config('sa.hash', case when current_setting('sa.mode') = 'seed'
                                  then extensions.crypt(:'sa_password', extensions.gen_salt('bf', 10)) else '' end, true) is not null as hashed \gset
\unset sa_password

-- Seed.
do $$
declare
  s text := pg_catalog.gen_random_uuid()::text;
  pw text := current_setting('sa.hash');
  e uuid;
  f uuid;
  p uuid;
  v_code text;
  link ops.registration_links;
  k integer;
  sc uuid;
  v_topic text;
  v_at timestamptz;
  qrow ops.sample_post_queue;
begin
  if current_setting('sa.mode') <> 'seed' then
    return;
  end if;
  -- The launch gate held open (inside this transaction only) for the seven grants, closed again below.
  perform pg_temp.sa_gate(true);
  e := pg_temp.sa_account(pg_temp.sa_id(s, 'creator'), 'acceptance-creator@staging-acceptance.invalid', 'Acceptance Creator',
                          'acceptance_creator', true, true, true, pw);
  -- The creator has finished first run (the fresh accounts have not).
  insert into social.profile_details (user_id, onboarded_at) values (e, pg_catalog.now()) on conflict (user_id) do update set onboarded_at = excluded.onboarded_at;
  p := pg_temp.sa_post(e, 'A post by the staging acceptance creator (test data, removed after each run).');
  for k in 1 .. 4 loop
    f := pg_temp.sa_account(pg_temp.sa_id(s, 'follower-' || k), 'acceptance-follower-' || k || '@staging-acceptance.invalid',
                            'Acceptance Follower ' || k, 'acceptance_follower_' || k, false, true, true, null);
    perform pg_temp.sa_get(f, pg_catalog.format('select public.app_follow(%L, %L)', e, 'search'));
    insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (f, p, pg_catalog.now() - interval '1 minute', 'visible');
    if k = 1 then
      -- Joined through the creator's referral link, written as the claim writes it.
      v_code := pg_temp.sa_get(e, 'select public.app_my_referral_link()') #>> '{}';
      select * into link from ops.registration_links l where l.code = v_code;
      insert into ops.registrations (user_id, link_id, kind, referrer_id, cohort, account_created_at)
      values (f, link.id, 'referral', e, 'tester', (select u.created_at from auth.users u where u.id = f));
      update ops.registration_links set uses = uses + 1 where id = link.id;
    end if;
  end loop;
  perform pg_temp.sa_account(pg_temp.sa_id(s, 'fresh-desktop'), 'acceptance-fresh-desktop@staging-acceptance.invalid',
                             'Acceptance Desktop', null, true, true, true, pw);
  perform pg_temp.sa_account(pg_temp.sa_id(s, 'fresh-mobile'), 'acceptance-fresh-mobile@staging-acceptance.invalid',
                             'Acceptance Mobile', null, true, true, true, pw);
  perform pg_temp.sa_account(pg_temp.sa_id(s, 'unconfirmed'), 'acceptance-unconfirmed@staging-acceptance.invalid',
                             'Acceptance Unconfirmed', null, true, false, false, pw);
  perform pg_temp.sa_gate(false);

  -- The sample creator: a confirmed, unused account that never signs in and is never a member (outside the gate),
  -- provisioned for the first content subject with no active sample creator (one per topic), with one approved post
  -- due now (at least 3 minutes from any other creator's queued post, as the queue's spacing rule requires).
  select n.id into v_topic from taxonomy.nodes n
  where n.version_id = taxonomy.active_version() and taxonomy.selectable_subject(n.version_id, n.id)
    and not exists (select 1 from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null and m.topic = n.id)
  order by n.id limit 1;
  if taxonomy.active_version() is null then
    v_topic := 'int.staging_acceptance';
  end if;
  -- Every subject already has an active sample creator (Staging once the founder provisioned the real ones): the seed
  -- never retires, replaces or touches one of them. It makes no acceptance sample creator; the run then reads a real
  -- sample creator's profile and post (read only), as the workflow's input step already falls back to.
  if v_topic is null then
    raise notice 'every content subject already has an active sample creator: no acceptance sample creator made, none touched';
    return;
  end if;
  sc := pg_temp.sa_account(pg_temp.sa_id(s, 'sample'), 'acceptance-sample@staging-acceptance.invalid', 'Acceptance Sample',
                           null, false, true, false, null);
  perform ops.provision_sample_creator('staging-acceptance', sc, v_topic, 'acceptance_sample', 'Acceptance Sample',
                                      'A sample creator made by the staging acceptance (test data, removed after each run).',
                                      'Staging acceptance: test data, removed after each run');
  select t into v_at from pg_catalog.generate_series(pg_catalog.now(), pg_catalog.now() - interval '1 day', interval '-3 minutes') t
  where not exists (select 1 from ops.sample_post_queue q where q.user_id <> sc and q.status <> 'cancelled'
                    and q.scheduled_at > t - interval '3 minutes' and q.scheduled_at < t + interval '3 minutes')
  order by t desc limit 1;
  if v_at is null then
    raise exception 'refused: no time in the last day is 3 minutes clear of other sample creators'' queued posts; nothing was changed';
  end if;
  perform ops.sample_queue_add('staging-acceptance', 'staging-acceptance', 'staging-acceptance',
    pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('key', 'staging-acceptance-sample', 'account_topic', v_topic,
      'scheduled_at', v_at, 'topic', v_topic,
      'body', 'A post by the staging acceptance sample creator (test data, removed after each run).')),
    'Staging acceptance: test data, removed after each run');
  -- Published as the worker publishes one due row (ops.publish_due_sample_posts), for this row only.
  select * into qrow from ops.sample_post_queue q where q.user_id = sc and q.status = 'approved' for update;
  p := ops.sample_publish_one(qrow);
  update ops.sample_post_queue
  set status = 'published', post_id = p, attempts = 1, last_error = null, next_attempt_at = null, updated_at = pg_catalog.now()
  where id = qrow.id;
  insert into ops.sample_publish_log (queue_id, user_id, attempt, outcome, post_id) values (qrow.id, sc, 1, 'published', p);
end $$;

-- Remove.
do $$
declare
  x record;
  e jsonb;
  v_key text;
  v_recognition integer;
  v_eligible integer;
  v_n integer;
begin
  if current_setting('sa.mode') <> 'remove' then
    return;
  end if;
  -- The same simulated balance closure as a founder account deletion (as the review fixture's remove does).
  for x in select u.id from auth.users u join ops.member_access a on a.user_id = u.id
           where u.raw_user_meta_data ->> 'staging_acceptance' = 'true' and u.email like '%@staging-acceptance.invalid' loop
    e := sim.earnings_summary(x.id);
    select coalesce(sum(l.points) filter (where not l.redeemable), 0), coalesce(sum(l.points) filter (where l.redeemable), 0)
      into v_recognition, v_eligible
    from sim.points_ledger l
    where l.member_id = x.id and l.reverses is null and l.points > 0 and sim.award_state(l.id) in ('recognized', 'pending_review', 'approved');
    if v_recognition + v_eligible = 0 and coalesce((e -> 'creator' ->> 'locked_cents')::bigint, 0) = 0
       and coalesce((e -> 'consumer' ->> 'locked_cents')::bigint, 0) = 0 then
      continue;
    end if;
    for v_key in select l.source_key from sim.points_ledger l
                 where l.member_id = x.id and l.reverses is null and l.points > 0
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
            'staging-acceptance');
  end loop;
  delete from auth.users u where u.raw_user_meta_data ->> 'staging_acceptance' = 'true' and u.email like '%@staging-acceptance.invalid';
  get diagnostics v_n = row_count;
  perform pg_catalog.set_config('sa.removed', v_n::text, true);
  if exists (select 1 from auth.users u where u.email like '%@staging-acceptance.invalid' or u.raw_user_meta_data ->> 'staging_acceptance' = 'true') then
    raise exception 'an acceptance account is still there after removal (one not marked as acceptance data, or marked on another domain); nothing was changed';
  end if;
end $$;

-- Before anything is committed: the launch gate is exactly as it began, its recorded switches come in open-then-close
-- pairs, and every membership given here belongs to a marked acceptance account in the tester cohort.
do $$
begin
  if (select s.external_access_approved::text from ops.member_launch_settings s where s.id) is distinct from current_setting('sa.gate_open')
     or coalesce(current_setting('sa.gate', true), '') <> '' then
    raise exception 'FAIL: the launch gate is not as it began; nothing was changed';
  end if;
  if (select count(*) filter (where e.action = 'external_access_opened') - count(*) filter (where e.action = 'external_access_closed')
      from ops.member_launch_events e where e.actor = 'staging-acceptance') <> 0 then
    raise exception 'FAIL: an acceptance opening of the launch gate has no matching closing; nothing was changed';
  end if;
  if exists (select 1 from ops.member_access a where a.updated_by = 'staging-acceptance'
             and (a.cohort <> 'tester' or not exists (select 1 from auth.users u where u.id = a.user_id
                                                        and u.raw_user_meta_data ->> 'staging_acceptance' = 'true'))) then
    raise exception 'FAIL: a membership given by the acceptance is outside its marked tester accounts; nothing was changed';
  end if;
end $$;

commit;

-- After the transaction (read only).
select count(*) as sa_after from auth.users u where u.email like '%@staging-acceptance.invalid' \gset
select :'mode' = 'seed' as sa_seeded \gset
\if :sa_seeded
\echo 'STAGING ACCEPTANCE ACCOUNTS: SEEDED' :sa_after 'accounts (@staging-acceptance.invalid; the password is not shown)'
\else
\echo 'STAGING ACCEPTANCE ACCOUNTS: REMOVED; acceptance accounts left:' :sa_after
\endif
