-- STAGING ONLY. SP-UX-002 v1.3 review content for the founder acceptance on Staging (crevant-staging,
-- kpudeppgokpjhvaqrprn). Paste the whole file into the Supabase SQL editor of the Staging project and press Run,
-- after 01-staging-v13-activate.sql and after the staging review fixture accounts exist (README.md, step 3).
-- One transaction: all or nothing. Running it again adds nothing. Undo: 03-staging-v13-review-seed-remove.sql.
--
-- TEST ACCOUNTS ONLY. It acts only on the staging review fixture's own accounts (scripts/db/staging-review-fixture.sql,
-- marked {"staging_review_fixture": true}, members of the 'tester' cohort given by 'staging-review-fixture'):
--   @review_fixture_supporter     signs in: the ESTABLISHED review member (follows 4 creators, 3 in its Clique,
--                                  My Interests chosen, Help Shape Splitpost items in several statuses, one of them
--                                  recognised: 50 recognition points, not redeemable)
--   @review_fixture_new           made here, signs in: the NEW review member (no follows, no Clique, no interests).
--                                  Same mailbox as the supporter, with +v13new before the @; marked and granted
--                                  exactly as the fixture does, so the fixture's own remove deletes it too.
--   @review_fixture_c01 to c10    never sign in: creators. 30 posts in all, each labelled with 1 to 3 tx-0.3 topics
--                                  across Sports, Fitness, Food, Tech, Money, Music, Travel, Books, Film and Art;
--                                  c09 and c10 post once each, so they count as new creators.
-- Every member action goes through the member functions (app_*) as that fixture account (caps and rules apply);
-- status changes through the founder's own feedback functions, as the founder. The recognition goes through
-- sim.feedback_recognition_award, the real award function (Control Center's app_founder_feedback_recognise refuses
-- test accounts by design, so it cannot be used here): one award, 50 points, redeemable = false, economy = false,
-- recorded with the reason, on the fixture supporter only. Champions: the supporter and the ten creators opt in, then
-- sim.champions_refresh() runs. Test accounts are never counted or shown in Champions (ops.champions_excluded:
-- founder and tester cohorts), so the rankings stay empty for them by design; the summary shows it.
--
-- It refuses, changing nothing: member Production (env_identity.marker); a database without the six v1.3 migrations;
-- before 01 (tx-0.3 active and the ten switches on); without the fixture accounts; when any account it would act
-- on is not a fixture account; when a genuine account already uses @review_fixture_new or its address. Before
-- committing it proves that no genuine member's points, rewards eligibility, qualification, membership or policy
-- acceptance changed, and that the launch gate is exactly as it began.
begin;
set local lock_timeout = '10s';
set local statement_timeout = '300s';

-- 0. Where we are.
do $$
declare
  v_missing text;
  v_off text;
  v_s uuid;
  k integer;
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused, nothing changed: this is the member Production database (env_identity.marker); this file is for Staging only';
  end if;
  if pg_catalog.to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused, nothing changed: no migration history here; this is not the Staging database';
  end if;
  select pg_catalog.string_agg(m.v, ', ' order by m.v) into v_missing
  from unnest(array['20270126000000', '20270126100000', '20270126300000', '20270126400000', '20270126500000', '20270126600000']) m(v)
  where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v);
  if v_missing is not null then
    raise exception 'refused, nothing changed: the v1.3 migrations % are not applied here', v_missing;
  end if;
  if (select count(*) from ops.member_access where cohort = 'founder') <> 1
     or (select s.founder_user_id from ops.member_launch_settings s where s.id)
        is distinct from (select a.user_id from ops.member_access a where a.cohort = 'founder') then
    raise exception 'refused, nothing changed: expected exactly one founder account here, the launch founder';
  end if;
  if not pg_catalog.has_function_privilege('ops.set_external_access(text, boolean, text)', 'execute') then
    raise exception 'refused, nothing changed: the connection is not the database owner (use the SQL editor of the Staging project)';
  end if;
  if (select v.release from taxonomy.versions v where v.id = taxonomy.active_version()) is distinct from 'tx-0.3' then
    raise exception 'refused, nothing changed: tx-0.3 is not the active taxonomy; run 01-staging-v13-activate.sql first';
  end if;
  select pg_catalog.string_agg(f, ', ') into v_off
  from unnest(array['ux13_navigation', 'ux13_post_layout', 'ux13_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover',
                    'ux13_feedback', 'ux13_home_suggestions', 'feedback_recognition', 'community_champions', 'creator_profiles']) f
  where not ops.feature_on(f);
  if v_off is not null then
    raise exception 'refused, nothing changed: switched off: % (run 01-staging-v13-activate.sql first; creator_profiles is on since Wave 2)', v_off;
  end if;
  if (select r.paused from sim.reward_settings r where r.id) then
    raise exception 'refused, nothing changed: rewards are paused, so the recognition can''t be recorded';
  end if;
  -- The fixture accounts, made by the staging review fixture (GitHub Actions, "Staging review fixture", journey loyalty).
  select u.id into v_s from auth.users u join public.profiles p on p.id = u.id and p.username = 'review_fixture_supporter';
  if v_s is null or not exists (
       select 1 from auth.users u join ops.member_access a on a.user_id = u.id and a.status = 'active' and a.cohort = 'tester'
                                                           and a.updated_by = 'staging-review-fixture'
       where u.id = v_s and u.raw_user_meta_data ->> 'staging_review_fixture' = 'true' and u.email !~ '\.invalid$') then
    raise exception 'refused, nothing changed: the fixture supporter @review_fixture_supporter is not here as a fixture tester. Run GitHub Actions, "Staging review fixture", mode seed, journey loyalty, first';
  end if;
  for k in 1 .. 10 loop
    if not exists (select 1 from auth.users u join ops.member_access a on a.user_id = u.id and a.status = 'active' and a.cohort = 'tester'
                                                                    and a.updated_by = 'staging-review-fixture'
                   where lower(u.email) = 'review-fixture-creator-' || k || '@staging-fixture.invalid'
                     and u.raw_user_meta_data ->> 'staging_review_fixture' = 'true') then
      raise exception 'refused, nothing changed: fixture creator % is not here as a fixture tester. Run GitHub Actions, "Staging review fixture", mode seed, journey loyalty, first', k;
    end if;
  end loop;
  -- Nothing the seed names may be a genuine account.
  if exists (select 1 from auth.users u left join public.profiles p on p.id = u.id
             where (p.username ~ '^review_fixture_' or lower(u.email) ~ '@staging-fixture\.invalid$'
                    or lower(u.email) = pg_catalog.regexp_replace((select lower(x.email) from auth.users x where x.id = v_s), '^([^@+]+)(\+[^@]*)?@', '\1+v13new@'))
               and (coalesce(u.raw_user_meta_data ->> 'staging_review_fixture', '') <> 'true'
                    or not exists (select 1 from ops.member_access a where a.user_id = u.id and a.cohort = 'tester'
                                   and a.updated_by = 'staging-review-fixture'))) then
    raise exception 'refused, nothing changed: an account with a review fixture name or address is not a fixture tester; the seed acts on test accounts only';
  end if;
  perform pg_catalog.set_config('v13.supporter', v_s::text, true);
  perform pg_catalog.set_config('v13.founder', (select a.user_id::text from ops.member_access a where a.cohort = 'founder'), true);
end $$;
select set_config('v13.gate_open', (select s.external_access_approved::text from ops.member_launch_settings s where s.id), true) is not null
  as gate_state_recorded;

-- Is this a staging review fixture account? Marked, a tester given by the fixture, and one of its named accounts.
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

-- One statement as a fixture account (its JWT, the authenticated role). Refuses any other account.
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

-- One statement as the founder (the founder's own feedback functions).
create function pg_temp.v13_founder(p_sql text) returns void language plpgsql as $$
begin
  perform pg_catalog.set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', pg_catalog.current_setting('v13.founder'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_sql;
  reset role;
  perform pg_catalog.set_config('request.jwt.claims', '', true);
end $$;

-- Ids of this seed, fixed for one seed (salted by the new review member's id, new after each removal).
create function pg_temp.v13_id(p_what text) returns uuid language sql stable as $$
  select pg_catalog.md5('staging-v13-review:' || pg_catalog.current_setting('v13.salt') || ':' || p_what)::uuid $$;

-- Genuine members and the rules, before anything is done: compared again before committing.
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

-- 1. The new review member (made once, exactly as the fixture makes its supporter: a registration-shaped account
-- with the required documents accepted, a tester given inside the launch gate's own recorded open and close).
do $$
declare
  v_s uuid := pg_catalog.current_setting('v13.supporter')::uuid;
  v_email text := pg_catalog.regexp_replace((select lower(u.email) from auth.users u where u.id = v_s), '^([^@+]+)(\+[^@]*)?@', '\1+v13new@');
  v_n uuid;
  v_open boolean;
  v_cols text := 'id, email, email_confirmed_at, raw_user_meta_data, created_at';
  v_vals text;
  c record;
begin
  select u.id into v_n from auth.users u where lower(u.email) = v_email;
  if v_n is null then
    v_n := pg_catalog.gen_random_uuid();
    v_vals := pg_catalog.format('%L, %L, now(), %L, now()', v_n, v_email,
      '{"staging_review_fixture": true, "staging_v13_review": true}'::jsonb
      || coalesce((select pg_catalog.jsonb_build_object('policies_accepted',
                     pg_catalog.jsonb_object_agg(r.document, r.version) || '{"wording": "staging-review-fixture"}'::jsonb)
                   from ops.policy_requirements r having count(*) > 0), '{}'::jsonb));
    for c in select x.col, x.val from (values
        ('instance_id', pg_catalog.quote_literal('00000000-0000-0000-0000-000000000000')),
        ('aud', '''authenticated'''), ('role', '''authenticated'''),
        ('raw_app_meta_data', pg_catalog.quote_literal('{"provider": "email", "providers": ["email"], "staging_review_fixture": true}')),
        ('updated_at', 'now()'),
        ('confirmation_token', ''''''), ('recovery_token', ''''''), ('email_change_token_new', ''''''),
        ('email_change_token_current', ''''''), ('email_change', ''''''), ('phone_change', ''''''),
        ('phone_change_token', ''''''), ('reauthentication_token', '''''')) x(col, val)
      where exists (select 1 from information_schema.columns i
                    where i.table_schema = 'auth' and i.table_name = 'users' and i.column_name = x.col and i.is_generated = 'NEVER') loop
      v_cols := v_cols || ', ' || c.col;
      v_vals := v_vals || ', ' || c.val;
    end loop;
    execute pg_catalog.format('insert into auth.users (%s) values (%s)', v_cols, v_vals);
    if pg_catalog.to_regclass('auth.identities') is not null then
      v_cols := 'user_id, identity_data, provider';
      v_vals := pg_catalog.format('%L, %L, %L', v_n,
                  pg_catalog.jsonb_build_object('sub', v_n::text, 'email', v_email, 'email_verified', true), 'email');
      for c in select x.col, x.val from (values
          ('provider_id', pg_catalog.quote_literal(v_n::text)), ('created_at', 'now()'), ('updated_at', 'now()')) x(col, val)
        where exists (select 1 from information_schema.columns i
                      where i.table_schema = 'auth' and i.table_name = 'identities' and i.column_name = x.col and i.is_generated = 'NEVER') loop
        v_cols := v_cols || ', ' || c.col;
        v_vals := v_vals || ', ' || c.val;
      end loop;
      execute pg_catalog.format('insert into auth.identities (%s) values (%s)', v_cols, v_vals);
    end if;
  end if;
  if not exists (select 1 from ops.member_access a where a.user_id = v_n and a.status = 'active' and a.cohort = 'tester') then
    select s.external_access_approved into v_open from ops.member_launch_settings s where s.id for update;
    if not v_open then
      perform ops.set_external_access('staging-review-fixture', true, 'APPROVE EXTERNAL MEMBER ACCESS');
    end if;
    perform ops.grant_member_access(v_n, 'tester', 'staging-review-fixture', null, 'Staging review fixture: test data (v1.3 new review member)');
    if not v_open then
      perform ops.set_external_access('staging-review-fixture', false);
    end if;
  end if;
  perform pg_catalog.set_config('v13.salt', v_n::text, true);
  perform pg_catalog.set_config('v13.new', v_n::text, true);
  -- From here on, every action is through pg_temp.v13_as, which refuses anything but a fixture account.
  perform pg_temp.v13_as(v_n, $q$select public.app_attest_adult('adult-v1')$q$);
  if not exists (select 1 from public.profiles p where p.id = v_n and p.username = 'review_fixture_new') then
    perform pg_temp.v13_as(v_n, $q$select public.app_set_profile('review_fixture_new', 'Review fixture new member')$q$);
  end if;
end $$;

-- 2. Content, follows, interests, feedback, recognition and Champions, as the fixture accounts.
do $$
declare
  v_s uuid := pg_catalog.current_setting('v13.supporter')::uuid;
  v_founder uuid := pg_catalog.current_setting('v13.founder')::uuid;
  c uuid[];
  v_post uuid;
  v_rid uuid;
  v_fb uuid[];
  v_award bigint;
  p record;
  k integer;
begin
  -- The member feedback limit (3 in 10 minutes) applies to the seed too: refuse cleanly rather than half way.
  if not exists (select 1 from ops.feedback f where f.client_request_id = pg_temp.v13_id('feedback:1'))
     and exists (select 1 from ops.feedback f where f.submitter_id = v_s and f.created_at > pg_catalog.now() - interval '10 minutes') then
    raise exception 'refused, nothing changed: the fixture supporter sent feedback in the last 10 minutes (the member limit); run this again in 10 minutes';
  end if;
  c := array(select u.id from generate_series(1, 10) g(i)
             join auth.users u on lower(u.email) = 'review-fixture-creator-' || g.i || '@staging-fixture.invalid' order by g.i);
  -- Posts: creator, number, topics (the first topic's interest is the post's subject), text.
  for p in select * from (values
      (1, 1, array['top.football', 'top.fitness_exercise'], 'Five-a-side tonight and a quick warm-up routine that keeps knees happy.'),
      (1, 2, array['top.football'], 'Matchday thoughts: why pressing high works for small teams.'),
      (1, 3, array['top.basketball', 'top.healthy_living'], 'Pickup basketball and what I eat before a long run of games.'),
      (1, 4, array['top.sports'], 'The best sports moments of the week, in one list.'),
      (2, 1, array['top.home_cooking', 'top.quick_meals'], 'A twenty-minute weeknight stew from what is already in the cupboard.'),
      (2, 2, array['top.baking'], 'Sourdough attempt number four: finally an open crumb.'),
      (2, 3, array['top.food_cooking', 'top.healthy_living', 'top.travel_tips'], 'Eating well on the road: three meals I make in any hotel kitchen.'),
      (2, 4, array['top.home_cooking'], 'Sunday batch cooking for the week ahead.'),
      (3, 1, array['top.ai', 'top.software_coding'], 'I asked an AI to review my code. Here is what it caught and what it missed.'),
      (3, 2, array['top.gadgets'], 'Three gadgets I actually use every day.'),
      (3, 3, array['top.technology', 'top.personal_finance', 'top.side_income'], 'The tech I use to run a small side business on a budget.'),
      (3, 4, array['top.ai'], 'Plain words on what AI assistants are good at today.'),
      (4, 1, array['top.afrobeats', 'top.music'], 'My Afrobeats playlist for the week.'),
      (4, 2, array['top.hip_hop'], 'Five hip hop verses worth reading as poetry.'),
      (4, 3, array['top.rnb', 'top.movies'], 'R&B songs that made the best film soundtracks.'),
      (4, 4, array['top.music'], 'What I am listening to while I work.'),
      (5, 1, array['top.travel', 'top.budget_travel'], 'A long weekend away on a small budget.'),
      (5, 2, array['top.travel_tips'], 'Packing light: the list I reuse for every trip.'),
      (5, 3, array['top.luxury_travel', 'top.food_cooking'], 'One splurge night: the hotel dinner worth saving for.'),
      (5, 4, array['top.travel'], 'Where I am going next, and why.'),
      (6, 1, array['top.fiction', 'top.book_reviews'], 'A short review of the novel everyone is lending me.'),
      (6, 2, array['top.non_fiction'], 'Non-fiction that changed how I plan my week.'),
      (6, 3, array['top.movies', 'top.documentaries', 'top.books_writing'], 'From book to screen: a documentary that got it right.'),
      (6, 4, array['top.tv_series'], 'The series I finished in a weekend.'),
      (7, 1, array['top.personal_finance', 'top.side_income'], 'How I track a side income without a spreadsheet headache.'),
      (7, 2, array['top.entrepreneurship'], 'What I wish I knew before my first small business.'),
      (8, 1, array['top.painting_drawing', 'top.digital_art'], 'From a pencil sketch to a finished digital painting.'),
      (8, 2, array['top.art_design'], 'Design ideas from a museum afternoon.'),
      (9, 1, array['top.football', 'top.mobility', 'top.home_cooking'], 'New here: Sunday league, a mobility routine and the meal after.'),
      (10, 1, array['top.ai', 'top.music'], 'New here: making music with AI tools, first try.')) x(k, n, topics, body) loop
    v_rid := pg_temp.v13_id('post:' || p.k || ':' || p.n);
    select s.id into v_post from social.posts s where s.author_id = c[p.k] and s.client_request_id = v_rid;
    if v_post is null then
      perform pg_temp.v13_as(c[p.k], pg_catalog.format('select public.app_create_post(%L, %L::uuid)',
        p.body || ' (Staging review content, test data.)', v_rid));
      select s.id into v_post from social.posts s where s.author_id = c[p.k] and s.client_request_id = v_rid;
      perform pg_temp.v13_as(c[p.k], pg_catalog.format('select public.app_set_post_labels(%L::uuid, null, %L::text[], null)', v_post, p.topics));
    end if;
  end loop;

  -- A repost the established member sees from a creator it follows (c01 reposts c07's first post).
  v_post := (select s.id from social.posts s where s.author_id = c[7] and s.client_request_id = pg_temp.v13_id('post:7:1'));
  if not exists (select 1 from social.reposts r where r.reposter_id = c[1] and r.post_id = v_post) then
    perform pg_temp.v13_as(c[1], pg_catalog.format('select public.app_repost(%L::uuid)', v_post));
  end if;

  -- The established member: follows c01 to c04, c01 to c03 in its Clique, and My Interests (once). Four creators
  -- keep its first Home page under 20 rows, so the labelled suggestions (1 in 5) show on it at once.
  for k in 1 .. 4 loop
    if not exists (select 1 from social.follows f where f.follower_id = v_s and f.creator_id = c[k]) then
      perform pg_temp.v13_as(v_s, pg_catalog.format('select public.app_follow(%L::uuid, %L)', c[k], 'discover'));
    end if;
    if k <= 3 and not exists (select 1 from social.clique_members m where m.fan_id = v_s and m.creator_id = c[k] and m.removed_at is null) then
      perform pg_temp.v13_as(v_s, pg_catalog.format('select public.app_clique_add(%L::uuid)', c[k]));
    end if;
  end loop;
  if not exists (select 1 from social.member_interest_nodes m where m.member_id = v_s and m.source = 'member') then
    perform pg_temp.v13_as(v_s, $q$select public.app_set_my_interests(array['top.football', 'top.personal_finance', 'top.digital_art', 'top.ai'], false, true)$q$);
  end if;

  -- Help Shape Splitpost: three items from the established member, one each from c01 and c02.
  for p in select * from (values
      (1, 1, 'feature', 'home', 'Let me pin one creator to the top of Home for a day.'),
      (2, 1, 'experience', 'discover', 'Discover would be easier with a dark mode for night reading.'),
      (3, 1, 'bug', 'post', 'The topic chips wrap oddly on a narrow phone screen.'),
      (4, 2, 'general', 'other', 'Creators would like to see which topics bring new followers.'),
      (5, 3, 'experience', 'discover', 'Please add a dark mode, the bright screen is hard at night.')) x(i, who, category, feature, body) loop
    perform pg_temp.v13_as(case p.who when 1 then v_s when 2 then c[1] else c[2] end,
      pg_catalog.format('select public.app_feedback_submit(%L, %L, %L, %L::uuid)', p.category, p.feature,
                        p.body || ' (Staging review, test data, ref ' || pg_catalog.left(pg_catalog.current_setting('v13.salt'), 4) || ')',
                        pg_temp.v13_id('feedback:' || p.i)));
  end loop;
  v_fb := array(select f.id from generate_series(1, 5) g(i)
                join ops.feedback f on f.client_request_id = pg_temp.v13_id('feedback:' || g.i) order by g.i);
  if pg_catalog.cardinality(v_fb) <> 5 then
    raise exception 'the five feedback items were not all recorded';
  end if;
  -- Statuses, as the founder: 1 verified (then recognised), 2 building, 3 new, 4 accepted, 5 linked to 2.
  if (select f.status from ops.feedback f where f.id = v_fb[1]) not in ('verified', 'recognised') then
    perform pg_temp.v13_founder(pg_catalog.format('select public.app_founder_feedback_set_status(%L::uuid, %L)', v_fb[1], 'verified'));
  end if;
  perform pg_temp.v13_founder(pg_catalog.format('select public.app_founder_feedback_set_status(%L::uuid, %L)', v_fb[2], 'building'));
  perform pg_temp.v13_founder(pg_catalog.format('select public.app_founder_feedback_set_status(%L::uuid, %L)', v_fb[4], 'accepted'));
  if (select f.status from ops.feedback f where f.id = v_fb[5]) <> 'linked' then
    perform pg_temp.v13_founder(pg_catalog.format('select public.app_founder_feedback_link(%L::uuid, %L::uuid)', v_fb[5], v_fb[2]));
  end if;

  -- The recognition, through the real award function, on the fixture supporter only.
  if not exists (select 1 from sim.recognition_awards a where a.feedback_id = v_fb[1]) then
    if not pg_temp.v13_fixture(v_s) then
      raise exception 'refused: the recognition may go to a fixture account only';
    end if;
    v_award := sim.feedback_recognition_award(v_s, v_fb[1],
                 coalesce((select pg_catalog.array_agg(f.id) from ops.feedback f where f.duplicate_of = v_fb[1]), '{}'),
                 v_founder, 'Staging v1.3 review: recognition shown on a test account (test data)');
    update ops.feedback set status = 'recognised', updated_at = pg_catalog.now() where id = v_fb[1];
    insert into ops.feedback_actions (feedback_id, actor_id, actor_label, action, from_status, to_status, detail)
    values (v_fb[1], v_founder, 'founder', 'status_changed', 'verified', 'recognised', 'Recognition award ' || v_award || ' (Staging review seed, test account)');
  end if;

  -- Champions: the fixture accounts opt in (test accounts are never counted or shown, by design), then the refresh.
  foreach v_post in array c || v_s loop
    if not coalesce((select x.show_in_champions from social.champion_preferences x where x.member_id = v_post), false) then
      perform pg_temp.v13_as(v_post, 'select public.app_champions_set_show(true)');
    end if;
  end loop;
  perform sim.champions_refresh();
end $$;

-- 3. Proof before committing: genuine members and the rules untouched; every row written now belongs to a fixture
-- account; the launch gate exactly as it began, its fixture openings paired with closings.
do $$
begin
  if pg_temp.v13_genuine() is distinct from pg_catalog.current_setting('v13.genuine_before') then
    raise exception 'FAIL: a genuine member''s points, eligibility, qualification, membership or policy acceptance, or a rule, changed; nothing was changed';
  end if;
  if exists (select 1 from social.posts s where s.created_at = pg_catalog.now() and not pg_temp.v13_fixture(s.author_id))
     or exists (select 1 from social.follows f where f.followed_at = pg_catalog.now() and not pg_temp.v13_fixture(f.follower_id))
     or exists (select 1 from social.clique_members m where m.added_at = pg_catalog.now() and not pg_temp.v13_fixture(m.fan_id))
     or exists (select 1 from social.reposts r where r.created_at = pg_catalog.now() and not pg_temp.v13_fixture(r.reposter_id))
     or exists (select 1 from social.member_interest_nodes m where m.created_at = pg_catalog.now() and not pg_temp.v13_fixture(m.member_id))
     or exists (select 1 from ops.feedback f where f.updated_at = pg_catalog.now() and not pg_temp.v13_fixture(f.submitter_id))
     or exists (select 1 from sim.recognition_awards a where a.approved_at = pg_catalog.now() and not pg_temp.v13_fixture(a.member_id))
     or exists (select 1 from sim.points_ledger l where l.created_at = pg_catalog.now() and l.member_id is not null and not pg_temp.v13_fixture(l.member_id))
     or exists (select 1 from social.champion_preferences x where x.updated_at = pg_catalog.now() and not pg_temp.v13_fixture(x.member_id)) then
    raise exception 'FAIL: something was written for an account that is not a fixture account; nothing was changed';
  end if;
  if (select s.external_access_approved::text from ops.member_launch_settings s where s.id) is distinct from pg_catalog.current_setting('v13.gate_open')
     or (select count(*) filter (where e.action = 'external_access_opened') - count(*) filter (where e.action = 'external_access_closed')
         from ops.member_launch_events e where e.actor = 'staging-review-fixture') <> 0 then
    raise exception 'FAIL: the launch gate is not as it began; nothing was changed';
  end if;
end $$;

commit;

-- The review summary (read only). Expected: see README.md, step 4. No address is shown.
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'sign_in', pg_catalog.jsonb_build_object(
      'established', '@review_fixture_supporter (the fixture supporter''s address, STAGING_FIXTURE_MEMBER_EMAIL)',
      'new', '@review_fixture_new (the same address with +v13new before the @; set its password with Forgot password)'),
  'accounts', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'username', p.username, 'display_name', p.display_name,
      'signs_in', u.email !~ '\.invalid$',
      'posts', (select count(*) from social.posts s where s.author_id = u.id and s.deleted_at is null),
      'labelled_posts', (select count(distinct l.post_id) from intel.post_labels l join social.posts s on s.id = l.post_id
                         where s.author_id = u.id and l.source = 'creator' and l.facet = 'topic'),
      'new_creator', social.is_new_creator(u.id),
      'follows', (select count(*) from social.follows f where f.follower_id = u.id),
      'clique', (select count(*) from social.clique_members m where m.fan_id = u.id and m.removed_at is null),
      'interests', (select count(*) from social.member_interest_nodes m where m.member_id = u.id),
      'feedback', (select coalesce(pg_catalog.jsonb_agg(f.status order by f.created_at, f.id), '[]'::jsonb) from ops.feedback f where f.submitter_id = u.id),
      'recognition', sim.feedback_recognition_points(u.id),
      'redeemable_recognition_points', (select coalesce(sum(l.points), 0) from sim.points_ledger l where l.member_id = u.id
                                        and l.action = 'feedback_recognition' and l.redeemable),
      'champions_opt_in', coalesce((select x.show_in_champions from social.champion_preferences x where x.member_id = u.id), false),
      'champions_rows', (select count(*) from sim.champions_totals t where t.member_id = u.id))
    order by p.username)
    from auth.users u join public.profiles p on p.id = u.id
    where u.raw_user_meta_data ->> 'staging_review_fixture' = 'true' and p.username ~ '^review_fixture_(supporter|new|c[0-9]+)$'),
  'champions', (select pg_catalog.jsonb_build_object(
      'launched_on', c.launched_on,
      'ranking_rows_all_members', (select count(*) from sim.champions_totals),
      'ranking_rows_test_accounts', (select count(*) from sim.champions_totals t join auth.users u on u.id = t.member_id
                                     where u.raw_user_meta_data ->> 'staging_review_fixture' = 'true'),
      'note', 'test accounts are never counted or shown in Champions (ops.champions_excluded), so their rows stay 0')
    from sim.champions_settings c where c.id),
  'genuine_members_unchanged', true,
  'committed', true
)) as staging_v13_review_seed;
