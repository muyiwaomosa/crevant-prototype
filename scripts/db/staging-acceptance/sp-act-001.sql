-- STAGING ONLY. SP-ACT-001 acceptance (docs/sp-act-001/STAGING-APPLY.md section 3): every row the database can
-- prove, in ONE transaction that is ALWAYS ROLLED BACK. Run by scripts/db/staging-acceptance.sh (manifest
-- scripts/db/staging-acceptance/MANIFEST; workflow "Staging acceptance", suite sql), or by hand:
--   STAGING_FOUNDER_ACCOUNT_ID=... psql "$STAGING_DB_URL" -X -f scripts/db/staging-acceptance/sp-act-001.sql
-- Ends with one line: SP-ACT-001 ACCEPTANCE: PASS, or an error naming the rows that failed.
--
-- Rows: 8 (required policies, visitor and member), 14 (funnel recording with the switch on, counts per step,
-- nothing personal), 15 (a sample creator provisioned through the owner function: recorded, sign-in disabled, not a
-- member), 17 (a small batch loaded, the queue resumed, the due row published once, a rerun adds nothing, pause stops
-- publishing at once), 18 (queue status: one row per active sample creator), 16 (a test member follows, Cliques and
-- reads the sample creator and earns exactly as with a genuine creator), 22 (referral visibility: the member who
-- joined through the link, places left today), 24 and 25 (the founder's reports: founder_activity adds up to each
-- class), 26 (creator insights: 4 viewers come back hidden, 5 are shown, as each creator), and 23 (the sample
-- economics acceptance, scripts/db/staging-sample-economics-acceptance.sql, included here so it has the sample
-- creator made above). Its rehearsal makes synthetic fans tester members, so the launch gate is opened around it inside
-- this transaction (as for the acceptance accounts). Until 20270124200000 is applied, the rehearsal function
-- (20270122000000) refuses while member documents are required (policies_not_accepted: it granted membership before
-- recording the fans' acceptances); row 23 then fails with that reason, naming the migration, and every other row
-- still runs. With 20270124200000 applied, row 23 passes with documents required too.
--
-- Nothing is kept. Every account, post, follow, award, queue row, switch change and launch gate switch below exists
-- only inside this transaction and disappears at its end; no other session ever sees any of it (they read committed
-- data only), so members and the controls in force are never affected, not even for a moment. The accounts are made
-- by scripts/db/staging-acceptance/accounts-lib.sql: @staging-acceptance.invalid addresses, marked as test data,
-- 'tester' members only; real members are only read (the founder's reports, the queue status). While this runs it
-- holds the launch gate's settings row, so a founder change to the gate waits until it ends (a few minutes at most).
--
-- Refuses, changing nothing: member Production (env_identity.marker), a database whose launch founder is not
-- STAGING_FOUNDER_ACCOUNT_ID (the staging founder, a staging environment secret), a database without the seven
-- SP-ACT-001 migrations, and a connection that is not the database owner.
\set ON_ERROR_STOP on
\pset footer off
\pset null '-'
-- The helpers and the sample economics acceptance are included inside this transaction, not as transactions of their own.
\set embedded 1
\getenv sa_founder STAGING_FOUNDER_ACCOUNT_ID
\if :{?sa_founder}
\else
  \set sa_founder ''
\endif

begin;
set local lock_timeout = '10s';
set local statement_timeout = '900s';
select set_config('sa.founder', lower(btrim(:'sa_founder')), true) <> '' as founder_given,
       set_config('sa.salt', gen_random_uuid()::text, true) is not null as run_salt;

-- 0. Where we are. Nothing has been changed yet.
do $$
declare
  v_founder text := current_setting('sa.founder');
  f text;
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); SP-ACT-001 acceptance runs on staging only';
  end if;
  if v_founder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id = v_founder::uuid) then
    raise exception 'refused: this database''s launch founder is not the staging founder account (STAGING_FOUNDER_ACCOUNT_ID); SP-ACT-001 acceptance runs on staging only';
  end if;
  foreach f in array array['public.app_registration_link_status(text)', 'public.app_required_policies()', 'ops.provision_sample_creator(text, uuid, text, text, text, text, text)',
                           'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)', 'public.app_my_referral_visibility()',
                           'public.app_founder_reporting_classes(integer)', 'ops.creator_insights_thresholded(jsonb, integer)'] loop
    if pg_catalog.to_regprocedure(f) is null then
      raise exception 'refused: % is missing: the seven SP-ACT-001 migrations (20270119000000 to 20270124100000) are not all applied here', f;
    end if;
  end loop;
  if not pg_catalog.has_function_privilege('ops.set_external_access(text, boolean, text)', 'execute')
     or not pg_catalog.has_function_privilege('ops.provision_sample_creator(text, uuid, text, text, text, text, text)', 'execute') then
    raise exception 'refused: the connection is not the database owner';
  end if;
end $$;
-- The launch gate as it is now; it must be exactly this at the end.
select set_config('sa.gate_open', (select s.external_access_approved::text from ops.member_launch_settings s where s.id), true) as gate_open_at_start;

\ir accounts-lib.sql

create temporary table sa_result (n serial, row_id text, criterion text, pass boolean, evidence text) on commit drop;
create function pg_temp.sa_row(p_row text, p_criterion text, p_pass boolean, p_evidence text) returns void language sql as $$
  insert into sa_result (row_id, criterion, pass, evidence) values (p_row, p_criterion, coalesce(p_pass, false), left(coalesce(p_evidence, '-'), 500)) $$;
create temporary table sa_people (k text primary key, id uuid not null, display text not null) on commit drop;
create function pg_temp.sa_p(p_k text) returns uuid language sql stable as $$ select id from sa_people where k = p_k $$;
create function pg_temp.sa_n(r jsonb, path text[]) returns bigint language sql immutable as $$ select coalesce((r #>> path)::bigint, 0) $$;
create temporary table sa_counts on commit drop as
select (select count(*) from ops.member_access) as members, (select count(*) from ops.registrations) as registrations;

-- 1. The test accounts (inside this transaction only): members M (reader), R (referrer), A (joined through R's link),
-- G (a genuine creator), H; creators C and D (row 26); and S, a confirmed account that is never a member (row 15).
do $$
declare
  s text := current_setting('sa.salt');
  tag text := left(replace(current_setting('sa.salt'), '-', ''), 8);
  p record;
begin
  -- The launch gate held open (inside this transaction only) for the seven grants, closed again below.
  perform pg_temp.sa_gate(true);
  for p in select * from (values ('m', 'Acceptance reader'), ('r', 'Acceptance referrer'), ('a', 'Acceptance referred'),
                                 ('g', 'Acceptance genuine creator'), ('h', 'Acceptance member'), ('c', 'Acceptance creator five'),
                                 ('d', 'Acceptance creator four')) x(k, display) loop
    insert into sa_people values (p.k, pg_temp.sa_account(pg_temp.sa_id(s, p.k), 'sa-' || tag || '-' || p.k || '@staging-acceptance.invalid',
                                                         p.display, 'sa_' || tag || '_' || p.k, true, true, true, null), p.display);
  end loop;
  insert into sa_people values ('s', pg_temp.sa_account(pg_temp.sa_id(s, 's'), 'sa-' || tag || '-s@staging-acceptance.invalid',
                                                       'Acceptance sample', null, true, true, false, null), 'Acceptance sample');
  perform pg_temp.sa_gate(false);
  if (select count(*) from ops.member_access a join sa_people x on x.id = a.user_id where a.status = 'active' and a.cohort = 'tester') <> 7 then
    raise exception 'the seven acceptance members are not all active testers';
  end if;
end $$;

-- Row 8 (R1.9): the policy versions register shows are exactly those the database requires.
do $$
declare
  req jsonb := ops.required_policies();
  -- Null (as JSON) while no document is required.
  visitor jsonb := nullif(pg_temp.sa_try(null, 'select public.app_required_policies()'), 'null'::jsonb);
  member jsonb := nullif(pg_temp.sa_try(pg_temp.sa_p('m'), 'select public.app_required_policies()'), 'null'::jsonb);
begin
  perform pg_temp.sa_row('8', 'register''s policy versions (app_required_policies, visitor and member) equal ops.required_policies()',
    visitor is not distinct from req and member is not distinct from req and not coalesce(visitor ? 'error', false),
    pg_catalog.format('required %s; visitor %s; member %s', coalesce(req::text, 'none'), coalesce(visitor::text, 'none'), coalesce(member::text, 'none')));
end $$;

-- Row 14 (R1.8): with the switch on (inside this transaction), one registration's steps are counted per step, and the
-- table holds no account, email or address.
update ops.feature_switches set enabled = true where feature = 'registration_funnel';
do $$
declare
  sess text := pg_catalog.md5('staging-acceptance-funnel:' || current_setting('sa.salt'));
  st text;
  ok boolean := true;
  counts jsonb;
  cols text;
  rep jsonb;
begin
  foreach st in array array['link_opened', 'form_submitted', 'signup_sent', 'resend_requested', 'confirmed', 'setup_completed'] loop
    ok := ok and pg_temp.sa_get(null, pg_catalog.format('select public.app_record_funnel_event(%L, %L, null)', sess, st)) = 'true'::jsonb;
  end loop;
  ok := ok and pg_temp.sa_get(null, pg_catalog.format('select public.app_record_funnel_event(%L, %L, %L)', sess, 'refused', 'full')) = 'true'::jsonb;
  select pg_catalog.jsonb_object_agg(e.event, e.n) into counts
  from (select event, count(*) as n from analytics.registration_funnel_events where session_id = sess group by event) e;
  select pg_catalog.string_agg(c.column_name, ',' order by c.column_name) into cols
  from information_schema.columns c where c.table_schema = 'analytics' and c.table_name = 'registration_funnel_events';
  rep := pg_temp.sa_try(pg_temp.sa_p('m'), 'select public.app_founder_registration_funnel(1)');
  perform pg_temp.sa_row('14', 'funnel on: each step of one registration counted once; nothing personal stored; members can''t read it',
    ok and counts = '{"link_opened": 1, "form_submitted": 1, "signup_sent": 1, "resend_requested": 1, "confirmed": 1, "setup_completed": 1, "refused": 1}'::jsonb
      and cols = 'event,id,occurred_at,reason,session_id'
      and not exists (select 1 from analytics.registration_funnel_events e where e.session_id !~ '^[0-9a-f]{32}$' or coalesce(e.reason, '') ~ '@')
      and rep ? 'error',
    pg_catalog.format('counts %s; columns %s; a member asking: %s', counts, cols, coalesce(rep ->> 'error', 'answered')));
  rep := pg_temp.sa_try((select s.founder_user_id from ops.member_launch_settings s where s.id), 'select public.app_founder_registration_funnel(1)');
  perform pg_temp.sa_row('14', 'the founder''s funnel report shows recording on and today''s steps',
    (rep ->> 'recording')::boolean is true
      and coalesce((select sum((x ->> 'events')::int) from pg_catalog.jsonb_array_elements(rep -> 'rows') x where x ->> 'event' = 'setup_completed'), 0) >= 1,
    left(coalesce(rep::text, 'none'), 300));
end $$;
\echo ''
\echo '--- Row 14: select event, count(*) from analytics.registration_funnel_events group by 1 (inside this transaction)'
select event, count(*) from analytics.registration_funnel_events group by 1 order by 1;

-- Row 15 (R2.2, R2.3): a sample creator provisioned through the owner function.
do $$
declare
  sid uuid := pg_temp.sa_p('s');
  topic text;
  holder uuid;
  tag text := left(replace(current_setting('sa.salt'), '-', ''), 8);
  banned text;
begin
  topic := coalesce(
    (select n.id from taxonomy.nodes n
     where taxonomy.active_version() is not null and n.version_id = taxonomy.active_version() and n.kind = 'interest'
       and taxonomy.selectable_subject(n.version_id, n.id)
       and not exists (select 1 from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null and m.topic = n.id)
     order by n.id limit 1),
    case when taxonomy.active_version() is null then 'int.acceptance_' || tag end);
  if topic is null then
    -- Every subject already has one (Staging with tx-0.3 active), and a subject holds one active sample creator: retire
    -- the first selectable subject's creator for this transaction only (rolled back with everything here) and use it.
    select n.id, m.user_id into topic, holder from taxonomy.nodes n
    join ops.managed_accounts m on m.kind = 'sample_creator' and m.retired_at is null and m.topic = n.id
    where taxonomy.active_version() is not null and n.version_id = taxonomy.active_version() and n.kind = 'interest'
      and taxonomy.selectable_subject(n.version_id, n.id)
    order by n.id limit 1;
    if topic is null then
      raise exception 'the active taxonomy has no selectable subject';
    end if;
    perform ops.retire_sample_creator('staging-acceptance', holder, 'Staging acceptance row 15 (rolled back)');
  end if;
  perform set_config('sa.topic', topic, true);
  perform ops.provision_sample_creator('staging-acceptance', sid, topic, 'sa_' || tag || '_sample', 'Acceptance sample (test)',
                                       'A sample creator made by the staging acceptance, inside a transaction that is rolled back.', 'Staging acceptance row 15');
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until') then
    execute 'select (banned_until > now() + interval ''100 years'')::text from auth.users where id = $1' into banned using sid;
  end if;
  perform pg_temp.sa_row('15', 'provisioned: ops.sample_actions records provisioned; sign-in disabled; not a member (member_access unchanged)',
    exists (select 1 from ops.sample_actions x where x.action = 'provisioned' and x.user_id = sid and x.actor = 'staging-acceptance')
      and ops.is_sample(sid) and banned = 'true'
      and not exists (select 1 from ops.member_access a where a.user_id = sid)
      and (select count(*) from ops.member_access) = (select members + 7 from sa_counts),
    pg_catalog.format('topic %s; sign-in disabled %s; members %s (before %s, plus the 7 acceptance testers)', topic, coalesce(banned, 'no Auth column'),
      (select count(*) from ops.member_access), (select members from sa_counts)));
exception when others then
  perform pg_temp.sa_row('15', 'a sample creator is provisioned', false, 'error: ' || sqlerrm);
end $$;

-- Row 17 (R2.4): a small batch (one row due now, one tomorrow), the queue resumed, the due row published once.
do $$
declare
  sid uuid := pg_temp.sa_p('s');
  tag text := left(replace(current_setting('sa.salt'), '-', ''), 8);
  free timestamptz[] := '{}';
  base timestamptz;
  t timestamptz;
  k integer;
  others integer := 0;
  m record;
  was_paused boolean := (select paused from ops.sample_publishing where id);
  n1 integer; n2 integer; n3 integer;
  posts1 bigint; posts2 bigint;
  row1 ops.sample_post_queue;
begin
  if not ops.is_sample(sid) then
    raise exception 'no sample creator from row 15';
  end if;
  -- Times clear of every other creator's queued row by more than 3 minutes (the loader's own spacing rule).
  foreach base in array array[pg_catalog.now() - interval '2 minutes',
                              (((pg_catalog.now() at time zone 'America/Toronto')::date + 1 + time '12:00') at time zone 'America/Toronto'),
                              pg_catalog.now() - interval '6 hours'] loop
    for k in 0 .. 300 loop
      t := base - pg_catalog.make_interval(mins => 7 * k);
      exit when not exists (select 1 from ops.sample_post_queue q where q.user_id <> sid and q.status <> 'cancelled'
                            and q.scheduled_at > t - interval '3 minutes' and q.scheduled_at < t + interval '3 minutes');
    end loop;
    free := free || t;
  end loop;
  perform ops.sample_queue_add('staging-acceptance', 'staging-acceptance', 'Staging acceptance', pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object('key', 'sa-' || tag || '-due', 'account_topic', current_setting('sa.topic'), 'scheduled_at', free[1],
                                  'body', 'Staging acceptance sample post, due now (test data, rolled back).'),
    pg_catalog.jsonb_build_object('key', 'sa-' || tag || '-tomorrow', 'account_topic', current_setting('sa.topic'), 'scheduled_at', free[2],
                                  'body', 'Staging acceptance sample post for tomorrow (test data, rolled back).')), 'Staging acceptance row 17');
  -- Only the acceptance creator publishes here: every other active creator is paused inside this transaction only.
  for m in select a.user_id from ops.managed_accounts a where a.kind = 'sample_creator' and a.retired_at is null and not a.publishing_paused and a.user_id <> sid loop
    perform ops.sample_creator_pause('staging-acceptance', m.user_id, true, 'Staging acceptance: only the test creator publishes, inside a rolled back transaction');
    others := others + 1;
  end loop;
  if was_paused then
    perform ops.sample_queue_resume('staging-acceptance', 'Staging acceptance row 17, inside a rolled back transaction');
  end if;
  n1 := ops.publish_due_sample_posts(50);
  select * into row1 from ops.sample_post_queue where content_key = 'sa-' || tag || '-due';
  posts1 := (select count(*) from social.posts where author_id = sid);
  n2 := ops.publish_due_sample_posts(50);
  posts2 := (select count(*) from social.posts where author_id = sid);
  perform set_config('sa.sample_post', coalesce(row1.post_id::text, ''), true);
  perform pg_temp.sa_row('17', 'the due row publishes once: one post, sample_publish_log published, a rerun makes no second post; tomorrow''s row waits',
    n1 = 1 and row1.status = 'published' and row1.post_id is not null and posts1 = 1 and n2 = 0 and posts2 = 1
      and (select count(*) from ops.sample_publish_log l where l.queue_id = row1.id and l.outcome = 'published') = 1
      and (select status from ops.sample_post_queue where content_key = 'sa-' || tag || '-tomorrow') = 'approved',
    pg_catalog.format('first run published %s (row %s), rerun %s; posts by the creator %s then %s; other creators paused here %s; queue was paused %s',
      n1, row1.status, n2, posts1, posts2, others, was_paused));
  -- Pause stops publishing at once: a second due row, then the queue paused.
  perform ops.sample_queue_add('staging-acceptance', 'staging-acceptance', 'Staging acceptance', pg_catalog.jsonb_build_array(
    pg_catalog.jsonb_build_object('key', 'sa-' || tag || '-paused', 'account_topic', current_setting('sa.topic'), 'scheduled_at', free[3],
                                  'body', 'Staging acceptance sample post held by the pause (test data, rolled back).')), 'Staging acceptance row 17');
  perform ops.sample_queue_pause('staging-acceptance', 'Staging acceptance row 17: pause');
  n3 := ops.publish_due_sample_posts(50);
  perform pg_temp.sa_row('17', 'pause stops publishing at once',
    n3 = 0 and (select status from ops.sample_post_queue where content_key = 'sa-' || tag || '-paused') = 'approved'
      and (select count(*) from social.posts where author_id = sid) = 1,
    pg_catalog.format('published while paused: %s', n3));
exception when others then
  perform pg_temp.sa_row('17', 'a small batch publishes its due row once', false, 'error: ' || sqlerrm);
end $$;

-- Row 18 (R2.4): ops.sample_queue_status, one row per active creator with today's counts and buffer days.
do $$
declare
  sid uuid := pg_temp.sa_p('s');
  v record;
begin
  select count(*) as n, count(distinct user_id) as creators,
         (select count(*) from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null) as active,
         bool_and(today_published is not null and buffer_days is not null and approved_remaining is not null) as columns_ok
  into v from ops.sample_queue_status;
  perform pg_temp.sa_row('18', 'sample_queue_status: one row per active sample creator, with today''s counts and buffer days',
    v.n = v.creators and v.n = v.active and v.columns_ok
      and (select q.today_published = (select count(*) from ops.sample_post_queue x where x.user_id = sid and x.status = 'published'
                                        and (x.scheduled_at at time zone 'America/Toronto')::date = (pg_catalog.now() at time zone 'America/Toronto')::date)
                  and q.buffer_days = 1
           from ops.sample_queue_status q where q.user_id = sid),
    pg_catalog.format('%s rows, %s creators, %s active sample creators (the acceptance creator included)', v.n, v.creators, v.active));
end $$;
\echo ''
\echo '--- Row 18: ops.sample_queue_status (inside this transaction; the acceptance creator included)'
select topic, display_label, publishing_paused, queue_paused, today_scheduled, today_published, today_failed, approved_remaining, buffer_days, buffer_low
from ops.sample_queue_status order by topic;

-- Row 16 (R2.2): a test member follows the sample creator, adds it to their Clique, reads its post, and earns exactly as
-- with a genuine creator's post (the loyalty engine while clique_loyalty is on, otherwise the legacy rules).
do $$
declare
  m uuid := pg_temp.sa_p('m');
  sid uuid := pg_temp.sa_p('s');
  g uuid := pg_temp.sa_p('g');
  sp uuid := nullif(current_setting('sa.sample_post', true), '')::uuid;
  gp uuid;
  f1 jsonb; f2 jsonb; c1 jsonb; c2 jsonb; rs jsonb;
  a_s jsonb; a_g jsonb;
  before_s bigint; before_g bigint; pts_s bigint; pts_g bigint;
  loyalty boolean := ops.feature_on('clique_loyalty');
  rv text;
begin
  if sp is null then
    raise exception 'no sample post from row 17';
  end if;
  gp := (pg_temp.sa_get(g, 'select public.app_create_post(''A genuine creator post for the staging acceptance (test data).'', gen_random_uuid())') #>> '{}')::uuid;
  f1 := pg_temp.sa_try(m, pg_catalog.format('select public.app_follow(%L, %L)', sid, 'discover'));
  f2 := pg_temp.sa_try(m, pg_catalog.format('select public.app_follow(%L, %L)', g, 'discover'));
  c1 := pg_temp.sa_try(m, pg_catalog.format('select public.app_clique_add(%L)', sid));
  c2 := pg_temp.sa_try(m, pg_catalog.format('select public.app_clique_add(%L)', g));
  if ops.feature_on('reading_sessions') then
    rs := pg_temp.sa_try(m, pg_catalog.format('select public.app_reading_session_start(%L, gen_random_uuid())', sp));
  end if;
  if loyalty then
    rv := coalesce((select (sim.reading_rules_current()).version), 'reading-v0');
    insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
    select m, p.id, p.author_id, 'text', 'reading', gen_random_uuid(), rv, 3000, 3000, pg_catalog.now() from social.posts p where p.id in (sp, gp);
    a_s := pg_temp.sa_try(m, pg_catalog.format('select public.app_loyalty_award(%L)', sp));
    a_g := pg_temp.sa_try(m, pg_catalog.format('select public.app_loyalty_award(%L)', gp));
    pts_s := coalesce((a_s ->> 'base')::bigint, 0) + coalesce((a_s ->> 'bonus')::bigint, 0);
    pts_g := coalesce((a_g ->> 'base')::bigint, 0) + coalesce((a_g ->> 'bonus')::bigint, 0);
  else
    before_s := (select coalesce(sum(points), 0) from sim.points_ledger where member_id = m and post_id = sp);
    before_g := (select coalesce(sum(points), 0) from sim.points_ledger where member_id = m and post_id = gp);
    a_s := pg_temp.sa_try(m, pg_catalog.format('select public.app_save(%L)', sp));
    a_g := pg_temp.sa_try(m, pg_catalog.format('select public.app_save(%L)', gp));
    pts_s := (select coalesce(sum(points), 0) from sim.points_ledger where member_id = m and post_id = sp) - before_s;
    pts_g := (select coalesce(sum(points), 0) from sim.points_ledger where member_id = m and post_id = gp) - before_g;
  end if;
  perform pg_temp.sa_row('16', 'a test member follows, Cliques and reads the sample creator, and earns as with a genuine creator',
    not (f1 ? 'error') and not (c1 ? 'error') and not (c2 ? 'error')
      and exists (select 1 from social.follows x where x.follower_id = m and x.creator_id = sid)
      and exists (select 1 from social.clique_members x where x.fan_id = m and x.creator_id = sid and x.removed_at is null)
      and (rs is null or (rs ? 'session' and coalesce((rs ->> 'eligible')::boolean, true)))
      and pts_s > 0 and pts_s = pts_g and coalesce(a_s ->> 'status', 'saved') = coalesce(a_g ->> 'status', 'saved'),
    pg_catalog.format('%s: sample post %s points (%s), genuine post %s points (%s); reading session %s; follow %s, Clique %s',
      case when loyalty then 'loyalty engine' else 'legacy rules' end, pts_s, coalesce(a_s ->> 'status', a_s ->> 'error', '-'),
      pts_g, coalesce(a_g ->> 'status', a_g ->> 'error', '-'), case when rs is null then 'off' else coalesce(rs ->> 'error', 'started') end,
      coalesce(f1 ->> 'error', 'ok'), coalesce(c1 ->> 'error', 'ok')));
exception when others then
  perform pg_temp.sa_row('16', 'a test member follows, Cliques and reads the sample creator', false, 'error: ' || sqlerrm);
end $$;

-- Row 22 (R2.9): A joins through R's referral link (written as the claim writes it); R sees A's display name and the
-- places left on the link today, in the registration check's own state.
do $$
declare
  r uuid := pg_temp.sa_p('r');
  a uuid := pg_temp.sa_p('a');
  v_code text;
  link ops.registration_links;
  chk text;
  v jsonb;
  expected text;
begin
  v_code := pg_temp.sa_get(r, 'select public.app_my_referral_link()') #>> '{}';
  select * into link from ops.registration_links l where l.code = v_code;
  insert into ops.registrations (user_id, link_id, kind, referrer_id, cohort, account_created_at)
  values (a, link.id, 'referral', r, 'tester', (select u.created_at from auth.users u where u.id = a));
  update ops.registration_links set uses = uses + 1 where id = link.id;
  chk := (ops.registration_check(v_code)).status;
  expected := case chk when 'valid' then 'open' when 'invalid' then 'no_link' else chk end;
  v := pg_temp.sa_get(r, 'select public.app_my_referral_visibility()');
  perform pg_temp.sa_row('22', 'My Split, Referrals: the display name of the member who joined through the link, and places left today',
    v -> 'joined' @> pg_catalog.jsonb_build_array((select display from sa_people where k = 'a'))
      and (v ->> 'joined_count')::int = 1 and (v ->> 'has_link')::boolean
      and v ->> 'state' = expected
      and (case when v ->> 'state' = 'open' then (v ->> 'places_left_today')::int between 0 and (v ->> 'per_link_daily')::int
                else (v ->> 'places_left_today')::int = 0 end)
      and (select array_agg(k order by k) from pg_catalog.jsonb_object_keys(v) k)
          = array['has_link', 'joined', 'joined_count', 'per_link_daily', 'places_left_today', 'shared_limit', 'state']
      and position('@' in v::text) = 0 and position(a::text in v::text) = 0,
    pg_catalog.format('answer %s; the registration check says %s', v, chk));
exception when others then
  perform pg_temp.sa_row('22', 'referral visibility', false, 'error: ' || sqlerrm);
end $$;

-- Row 26 (safeguard): as each creator, public.app_creator_insights: D, 4 followers who viewed, gets the small counts
-- hidden; C, 5, gets them; the raw computation (owner only) keeps 4.
do $$
declare
  c uuid := pg_temp.sa_p('c');
  d uuid := pg_temp.sa_p('d');
  cp uuid;
  dp uuid;
  fo uuid;
  cj jsonb; dj jsonb; draw jsonb;
begin
  cp := (pg_temp.sa_get(c, 'select public.app_create_post(''Creator five: a post for the staging acceptance (test data).'', gen_random_uuid())') #>> '{}')::uuid;
  dp := (pg_temp.sa_get(d, 'select public.app_create_post(''Creator four: a post for the staging acceptance (test data).'', gen_random_uuid())') #>> '{}')::uuid;
  for fo in select pg_temp.sa_p(k) from unnest(array['m', 'r', 'a', 'g', 'h']) k loop
    perform pg_temp.sa_get(fo, pg_catalog.format('select public.app_follow(%L, %L)', c, 'search'));
    insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (fo, cp, pg_catalog.now() - interval '1 minute', 'visible');
    if fo <> pg_temp.sa_p('h') then
      perform pg_temp.sa_get(fo, pg_catalog.format('select public.app_follow(%L, %L)', d, 'search'));
      insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (fo, dp, pg_catalog.now() - interval '1 minute', 'visible');
    end if;
  end loop;
  cj := pg_temp.sa_get(c, 'select public.app_creator_insights(7)');
  dj := pg_temp.sa_get(d, 'select public.app_creator_insights(7)');
  draw := ops.creator_insights(d, 7);
  perform pg_temp.sa_row('26', 'below the minimum (4 viewers): reached null and no top post; the raw count (owner only) keeps 4',
    dj #> '{attention,reached}' = 'null'::jsonb and dj #> '{attention,top_posts}' = '[]'::jsonb and (dj ->> 'people_minimum')::int = 5
      and (dj #>> '{attention,followers}')::int = 4 and (draw #>> '{attention,reached}')::int = 4,
    pg_catalog.format('creator four: %s; raw reached %s', dj -> 'attention', draw #>> '{attention,reached}'));
  perform pg_temp.sa_row('26', 'at the minimum (5 viewers): reached 5 and the post with 5 views, the creator''s own only',
    (cj #>> '{attention,reached}')::int = 5 and pg_catalog.jsonb_array_length(cj #> '{attention,top_posts}') = 1
      and (cj #>> '{attention,top_posts,0,views}')::int = 5 and (cj #>> '{attention,top_posts,0,id}')::uuid = cp
      and position(pg_temp.sa_p('m')::text in cj::text) = 0,
    pg_catalog.format('creator five: %s', cj -> 'attention'));
exception when others then
  perform pg_temp.sa_row('26', 'creator insights thresholds', false, 'error: ' || sqlerrm);
end $$;

-- Rows 24 and 25 (R3.3, R3.4, F13): the founder's reports, as the founder.
do $$
declare
  fid uuid := (select s.founder_user_id from ops.member_launch_settings s where s.id);
  r jsonb := pg_temp.sa_try(fid, 'select public.app_founder_reporting_classes(30)');
  fa jsonb := r -> 'founder_activity';
  am jsonb := pg_temp.sa_try(fid, 'select public.app_founder_activation_measures()');
  a jsonb := am -> 'founder_activity';
  f text; c text;
  bad text[] := '{}';
  facts integer := 0;
begin
  for f, c in select x.key, y.key from pg_catalog.jsonb_each(coalesce(r -> 'facts', '{}')) x, pg_catalog.jsonb_each(x.value) y loop
    facts := facts + 1;
    if pg_temp.sa_n(fa, array['facts', f, c, 'by_founder', 'events']) + pg_temp.sa_n(fa, array['facts', f, c, 'with_founder_content', 'events'])
       + pg_temp.sa_n(fa, array['facts', f, c, 'excluding_founder', 'events']) <> pg_temp.sa_n(r, array['facts', f, c, 'events']) then
      bad := bad || (f || ' class ' || c);
    end if;
  end loop;
  for c in select x from pg_catalog.jsonb_object_keys(coalesce(r -> 'connections_this_week', '{}')) x loop
    if pg_temp.sa_n(fa, array['connections_this_week', c, 'founder_dependent']) + pg_temp.sa_n(fa, array['connections_this_week', c, 'excluding_founder'])
       <> pg_temp.sa_n(r, array['connections_this_week', c]) then
      bad := bad || ('North Star pairs class ' || c);
    end if;
  end loop;
  perform pg_temp.sa_row('24', 'reporting classes: founder_activity splits each class (by the founder, the founder''s content, excluding the founder) and adds up; this week''s pairs too',
    not (r ? 'error') and r ? 'facts' and r ? 'classes' and r ? 'class_3_isolation' and fa ? 'definition' and facts > 0 and pg_catalog.cardinality(bad) = 0,
    case when r ? 'error' then 'error: ' || (r ->> 'error')
         else pg_catalog.format('%s fact and class pairs checked; not adding up: %s; founder accounts %s', facts,
                                coalesce(nullif(pg_catalog.array_to_string(bad, ', '), ''), 'none'), fa ->> 'founder_accounts') end);
  perform pg_temp.sa_row('25', 'activation measures: class 1, class 2 and total, and founder_activity (founder content, follows to the founder, activation with and without)',
    not (am ? 'error') and am ? 'by_class' and a ? 'definition' and a -> 'founder_is_measured_member' = 'false'::jsonb
      and pg_temp.sa_n(a, '{class_1_activated_7d}')
          = coalesce((select (x ->> 'activated_7d')::bigint from pg_catalog.jsonb_array_elements(am -> 'by_class') x where x ->> 'class_id' = '1'), 0)
      and pg_temp.sa_n(a, '{class_1_activated_7d_excluding_founder}') <= pg_temp.sa_n(a, '{class_1_activated_7d}')
      and pg_temp.sa_n(a, '{class_1_follows_to_founder}') <= pg_temp.sa_n(a, '{class_1_follows}'),
    case when am ? 'error' then 'error: ' || (am ->> 'error') else left(coalesce(a::text, 'no founder_activity'), 400) end);
end $$;

\echo ''
\echo '=== Row 23 (R3.2): the sample economics acceptance, inside this transaction, with the sample creator above ==='
-- Its rehearsal makes synthetic fans tester members, which the launch gate allows only while external access is open:
-- opened here inside this transaction only (never seen by another session), closed again right after. First a probe
-- rehearsal (one fan, always undone here): if the rehearsal function itself refuses on this database, row 23 fails
-- with its reason and the rest still runs.
do $$ begin perform pg_temp.sa_gate(true); end $$;
do $$
declare
  m date := (select g.m::date from pg_catalog.generate_series(
                      pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'America/Toronto') - interval '1 month',
                      pg_catalog.date_trunc('month', pg_catalog.now() at time zone 'America/Toronto') - interval '120 months',
                      interval '-1 month') g(m)
             where not exists (select 1 from sim.settlements s where s.month = g.m::date)
               and pg_catalog.now() >= sim.settlement_cutoff(g.m::date)
             order by g.m desc limit 1);
  e text;
begin
  begin
    perform ops.synthetic_settlement_rehearsal('acceptance', 'SP-ACT-001 acceptance: probe (undone)', 1, m, 0);
    raise exception 'sa-probe-ok';
  exception when others then
    e := sqlerrm;
  end;
  perform set_config('sa.econ_probe', e, true);
  if e <> 'sa-probe-ok' then
    perform pg_temp.sa_row('23', 'the synthetic settlement rehearsal runs here (needed by staging-sample-economics-acceptance.sql)', false,
      'the rehearsal refused: ' || e || case when e = 'policies_not_accepted' then
        ' (ops.synthetic_settlement_rehearsal grants its synthetic fans membership before it records their document acceptances,'
        || ' so it refuses while member documents are required (ops.policy_requirements); apply 20270124200000_rehearsal_acceptance_order,'
        || ' which records them first)' else '' end);
  end if;
end $$;
select current_setting('sa.econ_probe') = 'sa-probe-ok' as sa_econ_runs \gset
\if :sa_econ_runs
\ir ../staging-sample-economics-acceptance.sql
select pg_temp.sa_row('23', 'staging-sample-economics-acceptance.sql: genuine settlements and metrics identical with and without synthetic activity', true, :'se_result');
\endif
do $$ begin perform pg_temp.sa_gate(false); end $$;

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
    'external access open at start: ' || current_setting('sa.gate_open'));
end $$;

\echo ''
\echo '=== SP-ACT-001 acceptance rows (all inside this transaction; rolled back below) ==='
select row_id as "row", criterion, case when pass then 'pass' else 'FAIL' end as result, evidence from sa_result order by n;

do $$
declare
  bad text;
  rows_seen text;
begin
  select string_agg(distinct row_id, ', ') into bad from sa_result where not pass;
  select string_agg(distinct row_id, ',' order by row_id) into rows_seen from sa_result;
  if bad is not null then
    raise exception 'SP-ACT-001 ACCEPTANCE: FAIL (rows %; nothing kept)', bad;
  elsif rows_seen is distinct from '14,15,16,17,18,22,23,24,25,26,8,gate' then
    raise exception 'SP-ACT-001 ACCEPTANCE: FAIL (only rows % ran; nothing kept)', rows_seen;
  else
    raise notice 'SP-ACT-001 ACCEPTANCE: PASS (rows 8, 14, 15, 16, 17, 18, 22, 23, 24, 25, 26; % checks; nothing kept)', (select count(*) from sa_result);
  end if;
end $$;

rollback;
