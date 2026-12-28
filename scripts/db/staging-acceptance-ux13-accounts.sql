-- STAGING ONLY. The test accounts and content the SP-UX-002 v1.3 hosted acceptance signs in with and looks at
-- (e2e/hosted/sp-ux-002-v13.hosted.cjs), seeded at the start of a run of the workflow "Staging acceptance" (suite ux13)
-- and removed at its end by scripts/db/staging-acceptance-accounts.sql -v mode=remove, which removes every account
-- marked as acceptance data on @staging-acceptance.invalid, these included, with everything they made. Run:
--   STAGING_FOUNDER_ACCOUNT_ID=... psql "$STAGING_DB_URL" -X -q -v mode=check -f scripts/db/staging-acceptance-ux13-accounts.sql
--   STAGING_FOUNDER_ACCOUNT_ID=... STAGING_ACCEPTANCE_PASSWORD=... psql "$STAGING_DB_URL" -X -q -v mode=seed -f scripts/db/staging-acceptance-ux13-accounts.sql
--
-- check (read only, changes nothing): the run is possible. Every SP-UX-002 v1.3 switch is on (ux13_navigation,
-- ux13_post_layout, ux13_layout, ux13_three_topics, ux13_my_interests, ux13_discover, ux13_feedback,
-- ux13_home_suggestions, feedback_recognition, community_champions) and creator_profiles (post topics need it), the
-- active taxonomy is tx-0.3 with Football (Soccer) and Health & wellness selectable, and Home measurement is healthy
-- (Home suggests nothing otherwise, by design). Otherwise it refuses, naming everything that is not ready.
-- seed checks the same first, then (one transaction, committed only if the launch gate ends exactly as it began):
--
-- every account on the reserved .invalid domain (never deliverable), marked {"staging_acceptance": true}, a member only
-- of the 'tester' cohort (excluded from the North Star, activation, the scorecards, Community Champions and the
-- founder's measures), made by scripts/db/staging-acceptance/accounts-lib.sql as the SP-ACT-001 accounts are:
--   acceptance-ux13-established-{mobile,desktop}@  sign in (one per viewport, as each run changes what it sees): an
--       established review member, onboarded, following the Clique creator, three creators and a reposter, with the
--       Clique creator in their Clique; My Interests Football (Soccer) and Home cooking & recipes, suggestions on; two
--       posts of their own (one with topics); Community Champions opt-in on; three feedback items: an earlier
--       "dark mode" idea linked as a duplicate of the reposter's, one in progress (accepted), and one verified.
--       No recognition is awarded: an award records the founder as its approver, and an automated run must never
--       write an approval the founder did not give. The recognition display is covered by the founder's own review
--       seed, which the founder runs; the hosted script reports it as not covered by this run (a skip).
--   acceptance-ux13-new-{mobile,desktop}@  sign in: new members, onboarded, My Interests Football (Soccer), no follows,
--       no Clique, no posts (the cold start).
--   acceptance-ux13-*@ creators (never sign in: banned in Auth), each a tester member with a profile and posts written
--       through the member's own functions (app_create_post, app_set_post_labels with tx-0.3 topics, app_repost), dated
--       over the last day so Home has a page to mix:
--       clique (Acceptance Grace): two posts, unseen;  followed-1..3: three posts each (followed-1 sent the first
--       "dark mode" idea);  reposter (Acceptance Maya): one post, and a repost of a Home cooking post;
--       football (Acceptance Kofi Footwork, an established creator): six Football (Soccer) posts, not followed;
--       football-new (Acceptance Tunde, a new creator): three Football (Soccer) posts;  recipes (Acceptance Ebere):
--       four Home cooking & recipes posts.
-- Every text says it is test data. Nothing here acts on, or is written for, any account that is not one of these, and
-- nothing records the staging founder as having done or approved anything (their id is only compared). Every account that signs in
-- uses the password given in STAGING_ACCEPTANCE_PASSWORD (or -v password): made for each run and masked by the
-- workflow, stored only as a bcrypt hash, never printed. seed refuses if any acceptance account is already there.
--
-- Removal (scripts/db/staging-acceptance-accounts.sql -v mode=remove) closes each account's balances as a founder
-- account deletion does and
-- deletes the accounts; everything above cascades with them (posts, labels, reposts, follows, Clique, interests,
-- feedback, the Champions preference). Kept by design, as for every account
-- deletion: the deletion register, the membership audit trail, the launch gate's recorded open and close pair, the
-- feedback status history (ops.feedback_actions has no foreign key; its rows here carry actor_label
-- 'staging-acceptance'), the closed ledger rows and the balance closure, and the product events (test data, actor
-- cleared).
--
-- Refuses, changing nothing: member Production (env_identity.marker), and a database whose launch founder is not
-- STAGING_FOUNDER_ACCOUNT_ID (the staging founder, a staging environment secret).
--
-- -v purpose=pkga (suite pkga, SP-PRODUCT-003 v3.1 Package A, e2e/hosted/sp-product-003-pkga.hosted.cjs) seeds the
-- same accounts and content for the Package A hosted checks. Its readiness is Package A's own: 20270126900000
-- applied and my_split_tabs, membership_interest, repost_mutes and creator_profiles on, with tx-0.3 active (the
-- seeded posts carry its topics). It does not require the v1.3 switches or Home measurement, which Package A does not
-- use. Without -v purpose, the readiness is the v1.3 one above, unchanged.
--
-- -v purpose=pkgbf (suite pkgbf, SP-PRODUCT-003 v3.1 Packages B to F, e2e/hosted/sp-product-003-bf.hosted.cjs) seeds the
-- same accounts and content, and one comment by Grace on each established member's latest post (through the member's
-- own comment function), so the member has a notification and a conversation to answer. Its readiness: the five
-- migrations 20270127000000 to 20270127400000 applied and reactions, conversations, activity_centre and pilot_split on
-- (shadow_engine is the founder's own; it is reported, not required), with tx-0.3 active (the seeded posts carry its
-- topics).
--
-- -v purpose=sp005 (suite sp005, SP-PRODUCT-005, e2e/hosted/sp-product-005.hosted.cjs: before and after screenshots and
-- light checks for the founder's consolidated review) seeds the same accounts and content. Its readiness requires the
-- SP-PRODUCT-005 migrations applied (20270129000000 interface, 20270129200000 program switches, 20270129400000 split
-- journey), tx-0.3 active and the earlier member switches the seed writes through (creator_profiles, ux13_my_interests,
-- ux13_feedback), and NO SP-PRODUCT-005 switch: the same run takes the before set while they are off and
-- the after set once the founder has turned them on. It never reads or changes a switch beyond ops.feature_on. Only
-- while the existing member switches allow it (never turned on here): with reactions on, the reposter (Acceptance
-- Maya) adds one written reaction to the Clique creator's latest post (app_create_reaction, her own function), so Home
-- and her profile show a reaction; with conversations on, Grace comments on each established member's latest post as
-- for pkgbf, so Activity has a conversation row; the Champions opt-in is made only while community_champions is on.
-- Each established member also follows the new mobile member (Acceptance Nia Mobile), whose video reaction the hosted
-- run records through the app (SP-PRODUCT-005 real video picture in picture), so it reaches their Home.
-- All of it is marked as test data and removed with the accounts. Its check also prints, read only, whether the founder
-- has recorded a notice version covering the leaderboard ("SP005 CHAMPIONS NOTICE: awaiting", "recorded" or
-- "not-applied"; ops.champions_privacy_versions, never its contents), which the workflow hands to the hosted run.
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
\if :{?purpose}
\else
  \set purpose 'ux13'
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
set local statement_timeout = '180s';
select set_config('sa.mode', :'mode', true) is not null as mode_set,
       set_config('sa.founder', lower(btrim(:'sa_founder')), true) is not null as founder_set,
       set_config('sa.purpose', :'purpose', true) is not null as purpose_set,
       set_config('sa.password_given', (char_length(:'sa_password') >= 16)::text, true) is not null as password_checked \gset

do $$
declare
  v_founder text := current_setting('sa.founder');
  v_off text;
  v_release text;
  v_missing text;
  v_problems text[] := '{}';
begin
  if current_setting('sa.mode') not in ('check', 'seed') then
    raise exception 'refused: set -v mode=check or -v mode=seed (removal is scripts/db/staging-acceptance-accounts.sql -v mode=remove)';
  end if;
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); acceptance accounts are for staging only';
  end if;
  if v_founder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id = v_founder::uuid) then
    raise exception 'refused: this database''s launch founder is not the staging founder account (STAGING_FOUNDER_ACCOUNT_ID); acceptance accounts are for staging only';
  end if;

  if current_setting('sa.purpose') not in ('ux13', 'pkga', 'pkgbf', 'sp005') then
    raise exception 'refused: -v purpose must be ux13 (the default), pkga, pkgbf or sp005';
  end if;
  if current_setting('sa.purpose') = 'sp005' then
    -- Ready for the SP-PRODUCT-005 screenshots: its migrations applied and tx-0.3 active. No switch is required (the
    -- before set is taken with them off), and none is changed.
    if pg_catalog.to_regprocedure('public.app_activity_feed(timestamptz,integer)') is null
       or pg_catalog.to_regprocedure('public.app_member_post_counts(uuid)') is null
       or pg_catalog.to_regprocedure('public.app_champions_period(text)') is null
       or pg_catalog.to_regprocedure('public.app_my_points_by_source()') is null
       or pg_catalog.to_regprocedure('public.app_champions_set_show(boolean)') is null
       or not exists (select 1 from ops.feature_switches f where f.feature = 'live_points') then
      raise exception 'refused: not ready for the SP-PRODUCT-005 hosted screenshots: the SP-PRODUCT-005 migrations (20270129000000, 20270129200000, 20270129400000) are not all applied here';
    end if;
    -- The earlier member switches the seed itself writes through (topics, interests, feedback), never changed here.
    select pg_catalog.string_agg(x.f, ', ' order by x.o) into v_off
    from unnest(array['creator_profiles', 'ux13_my_interests', 'ux13_feedback']) with ordinality as x(f, o)
    where not ops.feature_on(x.f);
    if v_off is not null then
      v_problems := v_problems || ('switches the seed needs are off: ' || v_off);
    end if;
    select v.release into v_release from taxonomy.versions v where v.id = taxonomy.active_version();
    if v_release is distinct from 'tx-0.3' then
      v_problems := v_problems || ('the active taxonomy is ' || coalesce(v_release, 'none') || ', not tx-0.3');
    end if;
    if pg_catalog.cardinality(v_problems) > 0 then
      raise exception 'refused: not ready for the SP-PRODUCT-005 hosted screenshots: %', pg_catalog.array_to_string(v_problems, '; ');
    end if;
  end if;
  if current_setting('sa.purpose') = 'pkgbf' then
    -- Ready for the Package B to F hosted checks: the five migrations, the four member switches on, tx-0.3 active.
    if pg_catalog.to_regprocedure('public.app_my_pilot_split()') is null or pg_catalog.to_regprocedure('public.app_activity_summary()') is null
       or pg_catalog.to_regprocedure('public.app_conversation(uuid)') is null or pg_catalog.to_regprocedure('public.app_post_reactions(uuid[])') is null
       or pg_catalog.to_regprocedure('public.app_founder_shadow_run()') is null then
      raise exception 'refused: not ready for the SP-PRODUCT-003 Package B to F hosted checks: the five migrations (20270127000000 to 20270127400000) are not all applied here';
    end if;
    select pg_catalog.string_agg(x.f, ', ' order by x.o) into v_off
    from unnest(array['reactions', 'conversations', 'activity_centre', 'pilot_split']) with ordinality as x(f, o)
    where not ops.feature_on(x.f);
    if v_off is not null then
      v_problems := v_problems || ('switches off: ' || v_off);
    end if;
    select v.release into v_release from taxonomy.versions v where v.id = taxonomy.active_version();
    if v_release is distinct from 'tx-0.3' then
      v_problems := v_problems || ('the active taxonomy is ' || coalesce(v_release, 'none') || ', not tx-0.3');
    end if;
    if pg_catalog.cardinality(v_problems) > 0 then
      raise exception 'refused: not ready for the SP-PRODUCT-003 Package B to F hosted checks: %', pg_catalog.array_to_string(v_problems, '; ');
    end if;
  end if;
  if current_setting('sa.purpose') = 'pkga' then
    -- Ready for the Package A hosted checks: its migration, its three switches and creator profiles on, tx-0.3 active.
    if pg_catalog.to_regprocedure('public.app_earning_rules()') is null or pg_catalog.to_regprocedure('public.app_champions(text)') is null then
      raise exception 'refused: not ready for the SP-PRODUCT-003 Package A hosted checks: 20270126900000 (Package A) is not applied here';
    end if;
    select pg_catalog.string_agg(x.f, ', ' order by x.o) into v_off
    from unnest(array['my_split_tabs', 'membership_interest', 'repost_mutes', 'creator_profiles']) with ordinality as x(f, o)
    where not ops.feature_on(x.f);
    if v_off is not null then
      v_problems := v_problems || ('switches off: ' || v_off);
    end if;
    select v.release into v_release from taxonomy.versions v where v.id = taxonomy.active_version();
    if v_release is distinct from 'tx-0.3' then
      v_problems := v_problems || ('the active taxonomy is ' || coalesce(v_release, 'none') || ', not tx-0.3');
    else
      select pg_catalog.string_agg(x.id, ', ') into v_missing
      from unnest(array['int.sports', 'top.football', 'int.food', 'top.home_cooking', 'int.wellness']) x(id)
      where not exists (select 1 from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.id = x.id and n.status = 'active');
      if v_missing is not null then
        v_problems := v_problems || ('tx-0.3 is active but these are not active in it (activation copy not run?): ' || v_missing);
      end if;
    end if;
    if pg_catalog.cardinality(v_problems) > 0 then
      raise exception 'refused: not ready for the SP-PRODUCT-003 Package A hosted checks: %', pg_catalog.array_to_string(v_problems, '; ');
    end if;
  end if;

  -- Ready for the v1.3 acceptance: every switch on, tx-0.3 active, Home measurement healthy.
  if current_setting('sa.purpose') = 'ux13'
     and (pg_catalog.to_regprocedure('public.app_home_show_fewer(text)') is null or pg_catalog.to_regprocedure('public.app_champions(text)') is null
          or pg_catalog.to_regprocedure('public.app_founder_feedback_recognise(uuid,text)') is null) then
    raise exception 'refused: not ready for the SP-UX-002 v1.3 hosted acceptance: the v1.3 migrations (20270126000000 to 20270126600000) are not all applied here';
  end if;
  if current_setting('sa.purpose') = 'ux13' then
    select pg_catalog.string_agg(x.f, ', ' order by x.o) into v_off
    from unnest(array['ux13_navigation', 'ux13_post_layout', 'ux13_layout', 'ux13_three_topics', 'ux13_my_interests', 'ux13_discover',
                      'ux13_feedback', 'ux13_home_suggestions', 'feedback_recognition', 'community_champions', 'creator_profiles'])
         with ordinality as x(f, o)
    where not ops.feature_on(x.f);
    if v_off is not null then
      v_problems := v_problems || ('switches off: ' || v_off);
    end if;
    select v.release into v_release from taxonomy.versions v where v.id = taxonomy.active_version();
    if v_release is distinct from 'tx-0.3' then
      v_problems := v_problems || ('the active taxonomy is ' || coalesce(v_release, 'none') || ', not tx-0.3');
    else
      select pg_catalog.string_agg(x.id, ', ') into v_missing
      from unnest(array['int.sports', 'top.football', 'int.food', 'top.home_cooking', 'int.wellness']) x(id)
      where not exists (select 1 from taxonomy.nodes n where n.version_id = taxonomy.active_version() and n.id = x.id and n.status = 'active');
      if v_missing is not null then
        v_problems := v_problems || ('tx-0.3 is active but these are not active in it (activation copy not run?): ' || v_missing);
      end if;
    end if;
    if not analytics.home_measure_healthy() then
      v_problems := v_problems || text 'Home measurement is not healthy (measure_home off, or no successful analytics.home_measure() run within the fail-safe hours), so Home suggests nothing: schedule ux13-home-measure (10-STAGING-READINESS.md step 5) and let it run, or run select analytics.home_measure() once as the founder';
    end if;
    if pg_catalog.cardinality(v_problems) > 0 then
      raise exception 'refused: not ready for the SP-UX-002 v1.3 hosted acceptance: %', pg_catalog.array_to_string(v_problems, '; ');
    end if;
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
      raise exception 'refused: acceptance accounts are already here; remove them first (scripts/db/staging-acceptance-accounts.sql -v mode=remove)';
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

-- A post by a run account, through the member's own function, dated p_hours ago (so Home has a page to mix), with its
-- tx-0.3 topics set by the author (app_set_post_labels: the first topic decides the subject).
create function pg_temp.ux_post(p_author uuid, p_body text, p_hours numeric, p_topics text[]) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  v_id := pg_temp.sa_post(p_author, p_body || ' (Staging acceptance test data, removed after each run.)');
  update social.posts set created_at = pg_catalog.now() - pg_catalog.make_interval(mins => (p_hours * 60)::integer)
  where id = v_id and author_id = p_author;
  if pg_catalog.cardinality(p_topics) > 0 then
    perform pg_temp.sa_get(p_author, pg_catalog.format('select public.app_set_post_labels(%L, null, %L::text[], null)', v_id, p_topics));
  end if;
  return v_id;
end $$;

-- A member who signs in: onboarded (first run done), so the journeys start in the app.
create function pg_temp.ux_onboarded(p_id uuid) returns void language sql as $$
  insert into social.profile_details (user_id, onboarded_at) values (p_id, pg_catalog.now())
  on conflict (user_id) do update set onboarded_at = excluded.onboarded_at;
$$;

-- A creator who never signs in: a tester member with a profile, its account dated p_days ago (an established creator
-- is not counted as new, social.is_new_creator).
create function pg_temp.ux_creator(p_salt text, p_what text, p_display text, p_username text, p_days integer) returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  v_id := pg_temp.sa_account(pg_temp.sa_id(p_salt, 'ux13-' || p_what), 'acceptance-ux13-' || p_what || '@staging-acceptance.invalid',
                             p_display, p_username, false, true, true, null);
  update auth.users set created_at = pg_catalog.now() - pg_catalog.make_interval(days => p_days) where id = v_id;
  return v_id;
end $$;

-- A feedback item by a run account, through the member's own function.
create function pg_temp.ux_feedback(p_member uuid, p_category text, p_body text) returns uuid language sql as $$
  select (pg_temp.sa_get(p_member, pg_catalog.format('select public.app_feedback_submit(%L, %L, %L, gen_random_uuid())',
            p_category, 'other', p_body || ' (Staging acceptance test data.)')) #>> '{}')::uuid;
$$;

-- A status change on a run account's feedback, written as the founder's functions write it, recorded under the
-- acceptance's own label (no founder session is used).
create function pg_temp.ux_feedback_status(p_id uuid, p_status text, p_duplicate_of uuid) returns void language plpgsql as $$
declare
  v_from text;
begin
  select f.status into v_from from ops.feedback f join auth.users u on u.id = f.submitter_id
  where f.id = p_id and u.raw_user_meta_data ->> 'staging_acceptance' = 'true' and u.email like '%@staging-acceptance.invalid'
  for update of f;
  if v_from is null then
    raise exception 'refused: feedback status changes only on a run account''s own feedback';
  end if;
  update ops.feedback set status = p_status, duplicate_of = p_duplicate_of, updated_at = pg_catalog.now() where id = p_id;
  insert into ops.feedback_actions (feedback_id, actor_id, actor_label, action, from_status, to_status, detail)
  values (p_id, null, 'staging-acceptance', 'status_changed', v_from, p_status, 'Staging acceptance test data');
end $$;

-- Seed.
do $$
declare
  s text := pg_catalog.gen_random_uuid()::text;
  pw text := current_setting('sa.hash');
  clique uuid;
  followed uuid[] := '{}';
  reposter uuid;
  football uuid;
  football_new uuid;
  recipes uuid;
  m uuid;
  vp text;
  k integer;
  p uuid;
  first_dark uuid;
  fb uuid;
  grace_latest uuid;
  r jsonb;
begin
  if current_setting('sa.mode') <> 'seed' then
    return;
  end if;
  -- The launch gate held open (inside this transaction only) for the grants, closed again below.
  perform pg_temp.sa_gate(true);

  -- Creators (never sign in).
  clique := pg_temp.ux_creator(s, 'clique', 'Acceptance Grace', 'acceptance_ux13_grace', 60);
  for k in 1 .. 3 loop
    followed := followed || pg_temp.ux_creator(s, 'followed-' || k, 'Acceptance Followed ' || k, 'acceptance_ux13_followed_' || k, 60);
  end loop;
  reposter := pg_temp.ux_creator(s, 'reposter', 'Acceptance Maya', 'acceptance_ux13_maya', 60);
  football := pg_temp.ux_creator(s, 'football', 'Acceptance Kofi Footwork', 'acceptance_ux13_kofi_foot', 60);
  football_new := pg_temp.ux_creator(s, 'football-new', 'Acceptance Tunde', 'acceptance_ux13_tunde', 0);
  recipes := pg_temp.ux_creator(s, 'recipes', 'Acceptance Ebere', 'acceptance_ux13_ebere', 60);

  -- Their posts, over the last day (newest first on Home): the Clique's two unseen, the followed creators' nine,
  -- football and recipes posts in between for the suggestions.
  grace_latest := pg_temp.ux_post(clique, 'Grace: rehearsal notes from tonight', 1, array['top.home_cooking']);
  perform pg_temp.ux_post(clique, 'Grace: the choir''s new song list', 7, '{}');
  for k in 1 .. 3 loop
    perform pg_temp.ux_post(followed[k], 'Followed creator ' || k || ': morning update', 0.5 + k, '{}');
    perform pg_temp.ux_post(followed[k], 'Followed creator ' || k || ': a tip for the week', 5 + k * 2, array['top.home_cooking']);
    perform pg_temp.ux_post(followed[k], 'Followed creator ' || k || ': looking back', 14 + k * 2, '{}');
  end loop;
  perform pg_temp.ux_post(reposter, 'Maya: what I am reading', 9, '{}');
  for k in 1 .. 6 loop
    perform pg_temp.ux_post(football, 'Kofi: match day thoughts ' || k, 1.5 + k * 2.5, array['top.football']);
  end loop;
  for k in 1 .. 3 loop
    perform pg_temp.ux_post(football_new, 'Tunde: five-a-side notes ' || k, 2.5 + k * 3, array['top.football']);
  end loop;
  for k in 1 .. 4 loop
    p := pg_temp.ux_post(recipes, 'Ebere: jollof, step ' || k, 3 + k * 4, array['top.home_cooking']);
    if k = 1 then
      -- Maya reposts the first: on Home it arrives as a repost from someone the member follows, crediting both.
      perform pg_temp.sa_get(reposter, pg_catalog.format('select public.app_repost(%L)', p));
    end if;
  end loop;
  if current_setting('sa.purpose') = 'sp005' and ops.feature_on('reactions') then
    -- SP-PRODUCT-005 (sp005 only, while reactions is on): Maya reacts to Grace's latest post, in writing, through her own
    -- function, newest on Home, so Home, the reaction card and her profile's Reactions show a reaction.
    -- v8.3 (20270131970000): reactions are videos, so where her function refuses a written reaction
    -- (reaction_video_required) it is written as a stored written reaction would be (still removed with the accounts).
    r := pg_temp.sa_try(reposter, pg_catalog.format('select public.app_create_reaction(%L, %L, gen_random_uuid())', grace_latest,
           'Maya: this is exactly how our rehearsals go! (Staging acceptance test data, removed after each run.)'));
    if jsonb_typeof(r) = 'object' and r ->> 'error' = 'reaction_video_required' then
      insert into social.posts (author_id, body, client_request_id)
      values (reposter, 'Maya: this is exactly how our rehearsals go! (Staging acceptance test data, removed after each run.)', gen_random_uuid())
      returning id into p;
      insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id)
      select p, reposter, x.id, x.author_id from social.posts x where x.id = grace_latest;
    elsif jsonb_typeof(r) = 'object' then
      raise exception 'Maya''s reaction: %', r ->> 'error';
    else
      p := (r #>> '{}')::uuid;
    end if;
    update social.posts set created_at = pg_catalog.now() - interval '15 minutes' where id = p and author_id = reposter;
  end if;

  -- The first "dark mode" idea (followed-1), which each established member's later one duplicates.
  first_dark := pg_temp.ux_feedback(followed[1], 'feature', 'Please add a dark mode for reading at night');
  update ops.feedback set created_at = pg_catalog.now() - interval '2 days' where id = first_dark;

  foreach vp in array array['mobile', 'desktop'] loop
    -- An established review member.
    m := pg_temp.sa_account(pg_temp.sa_id(s, 'ux13-established-' || vp), 'acceptance-ux13-established-' || vp || '@staging-acceptance.invalid',
                            'Acceptance Ama ' || initcap(vp), 'acceptance_ux13_ama_' || vp, true, true, true, pw);
    perform pg_temp.ux_onboarded(m);
    foreach p in array array[clique, reposter] || followed loop
      perform pg_temp.sa_get(m, pg_catalog.format('select public.app_follow(%L, %L)', p, 'search'));
    end loop;
    perform pg_temp.sa_get(m, pg_catalog.format('select public.app_clique_add(%L)', clique));
    -- Followed before every post above, so they are the member's unseen posts (Home counts posts since the follow).
    update social.follows set followed_at = pg_catalog.now() - interval '3 days' where follower_id = m;
    perform pg_temp.sa_get(m, $q$select public.app_set_my_interests(array['top.football', 'top.home_cooking'], false, true)$q$);
    perform pg_temp.ux_post(m, 'Ama: my first post here', 20, '{}');
    p := pg_temp.ux_post(m, 'Ama: Saturday''s match and the dinner after', 4, array['top.football', 'top.home_cooking']);
    if current_setting('sa.purpose') = 'pkgbf' or (current_setting('sa.purpose') = 'sp005' and ops.feature_on('conversations')) then
      -- Grace comments on it (Packages D and E): a notification and a conversation for the member to answer.
      perform pg_temp.sa_get(clique, pg_catalog.format('select public.app_add_comment(%L, %L, gen_random_uuid())', p,
                                                       'Grace: what a match! Which dish did you cook after? (Staging acceptance test data.)'));
    end if;
    -- (sp005 takes the before set too, so there only while community_champions is on; it is never turned on here.)
    if current_setting('sa.purpose') <> 'sp005' or ops.feature_on('community_champions') then
      perform pg_temp.sa_get(m, $q$select public.app_champions_set_show(true)$q$);
    end if;
    -- Feedback: a duplicate of the first dark mode idea (linked), one accepted, one verified (never recognised here).
    fb := pg_temp.ux_feedback(m, 'feature', 'Dark mode would make evening reading easier');
    update ops.feedback set created_at = pg_catalog.now() - interval '1 day' where id = fb;
    perform pg_temp.ux_feedback_status(fb, 'linked', first_dark);
    fb := pg_temp.ux_feedback(m, 'experience', 'Make it easier to find my saved posts');
    perform pg_temp.ux_feedback_status(fb, 'accepted', null);
    fb := pg_temp.ux_feedback(m, 'bug', 'The topic list scrolled back to the top after I picked one');
    perform pg_temp.ux_feedback_status(fb, 'verified', null);

    -- A new member (cold start): no follows, no Clique, no posts.
    m := pg_temp.sa_account(pg_temp.sa_id(s, 'ux13-new-' || vp), 'acceptance-ux13-new-' || vp || '@staging-acceptance.invalid',
                            'Acceptance Nia ' || initcap(vp), 'acceptance_ux13_nia_' || vp, true, true, true, pw);
    perform pg_temp.ux_onboarded(m);
    perform pg_temp.sa_get(m, $q$select public.app_set_my_interests(array['top.football'], false, true)$q$);
  end loop;
  if current_setting('sa.purpose') = 'sp005' then
    -- SP-PRODUCT-005 real video picture in picture (sp005 only): each established member follows the new mobile member
    -- (Acceptance Nia Mobile), whose video reaction the hosted run records through the app, so it reaches their Home as
    -- Maya's does. Through the member's own function, dated as their other follows; removed with the accounts.
    select u.id into p from auth.users u where u.email = 'acceptance-ux13-new-mobile@staging-acceptance.invalid';
    foreach vp in array array['mobile', 'desktop'] loop
      select u.id into m from auth.users u where u.email = 'acceptance-ux13-established-' || vp || '@staging-acceptance.invalid';
      perform pg_temp.sa_get(m, pg_catalog.format('select public.app_follow(%L, %L)', p, 'search'));
      update social.follows set followed_at = pg_catalog.now() - interval '3 days' where follower_id = m and creator_id = p;
    end loop;
  end if;
  perform pg_temp.sa_gate(false);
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
select count(*) as sa_after from auth.users u where u.email like 'acceptance-ux13-%@staging-acceptance.invalid' \gset
select :'mode' = 'seed' as sa_seeded \gset
\if :sa_seeded
\echo 'STAGING ACCEPTANCE UX13 ACCOUNTS: SEEDED' :sa_after 'accounts (@staging-acceptance.invalid; the password is not shown)'
\else
select :'purpose' = 'pkga' as sa_pkga, :'purpose' = 'pkgbf' as sa_pkgbf, :'purpose' = 'sp005' as sa_sp005 \gset
\if :sa_pkga
\echo 'STAGING ACCEPTANCE PACKAGE A: READY (Package A applied, my_split_tabs, membership_interest, repost_mutes and creator_profiles on, tx-0.3 active)'
\elif :sa_pkgbf
\echo 'STAGING ACCEPTANCE PACKAGES B TO F: READY (the five migrations applied, reactions, conversations, activity_centre and pilot_split on, tx-0.3 active)'
\elif :sa_sp005
\echo 'STAGING ACCEPTANCE SP-PRODUCT-005: READY (the SP-PRODUCT-005 migrations applied, tx-0.3 active; no switch required or changed)'
-- Read only, for the hosted run (the workflow hands it on as SP005_CHAMPIONS_NOTICE): whether the founder has recorded
-- a privacy notice version covering the leaderboard (20270129550000). Until then nobody can read a Champions board, and
-- the run reports "awaiting the founder's notice version". Only the state is printed, never the versions.
select pg_catalog.to_regclass('ops.champions_privacy_versions') is not null as sa_cpv \gset
\if :sa_cpv
select case when exists (select 1 from ops.champions_privacy_versions) then 'recorded' else 'awaiting' end as sa_champions_notice \gset
\else
\set sa_champions_notice 'not-applied'
\endif
\echo 'SP005 CHAMPIONS NOTICE:' :sa_champions_notice
\else
\echo 'STAGING ACCEPTANCE UX13: READY (every v1.3 switch on, tx-0.3 active, Home measurement healthy)'
\endif
\endif
