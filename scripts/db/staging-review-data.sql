-- Staging only: SP-PRODUCT-005 review data (founder decision Dec 19, 2026, Option A: "unmarked review members", strictly
-- on Staging). Fifteen fictional members with realistic profiles who use Splitpost as ordinary members do, so the
-- founder can review the complete SP-PRODUCT-005 experience (populated Champions boards, Connection Points progress
-- and relationship multipliers, reactions with a deleted original and a sequenced mention, the founder dashboard)
-- without anything being faked in the member's view.
--
-- Run by .github/workflows/staging-review-data.yml; tested by scripts/db/staging-review-data-test.sh. psql variables:
--   -v mode=check          read only: counts and states (never an email, password or id), and whether the review data
--                          is present ("SP005 REVIEW DATA: present|partial|absent"). Commits nothing.
--   -v mode=seed           create or top up the review data (committed). Idempotent: members, history, reactions and
--                          applications are made once; a re-run adds only this week's new posts and readings, so the
--                          weekly boards, Rising and the multipliers move on as they would for real members.
--   -v mode=remove         delete every registered review account and application through the registry
--                          (ops.review_accounts, ops.review_waitlist_entries) and prove nothing is left.
--   -v mode=sign-in-open   -v who=hosted|founder|media: give the designated review accounts the password in
--                          STAGING_REVIEW_SIGN_IN_PASSWORD (bcrypt only; never printed): hosted = Gita (the hosted
--                          screenshot run, a password made for that run), founder = Hana (the founder's own review
--                          sign-in, the staging environment secret STAGING_REVIEW_PASSWORD), media = every review
--                          account not open for the other two at that moment (the run that uploads the generated
--                          pictures and videos through the app's own functions, a password made for that run).
--   -v mode=sign-in-close  -v who=hosted|founder|media|all: clear those passwords again (no password: no sign-in).
--
-- Who they are. Ordinary members: cohort creator or fan (never sample, synthetic, managed, official, tester, founder or
-- administrator), so every eligibility, opt-in, privacy and integrity rule applies to them exactly as to a genuine
-- member, and nothing here changes a rule, an exclusion, a switch, a limit or a threshold. Each is registered in
-- ops.review_accounts (20270130300000), which counts them apart in the founder's reports (analytics.class_for 'test',
-- reporting class 3, test pairs in the North Star, never a settlement candidate) and drives the removal. Addresses are
-- on the reserved .invalid domain (review-NN@sp005-review.invalid): nothing can ever be delivered to them. They have no
-- password unless a sign-in-open run gives one.
--
--   creators   Ada (food, 14 months), Bola (music, 9 months), Chidi (tech, 4 months), Efe (art, 2 weeks)
--   both       Dayo (fitness: creates, and supports Ada and Bola), Femi (comedy: creates a little, supports Chidi;
--              does not opt in to Champions)
--   supporters Gita (very active, five creators in her Clique, the hosted run's account), Hana (active, the founder's
--              review sign-in), Ike (moderate), Jide (light: a few readings of two creators), Kemi (lapsed three months ago; does not
--              opt in), Lola (joined this week through Gita's referral link and followed a creator: a qualified
--              referral waiting for the founder's review), Musa (joined today through Hana's link, has not followed
--              anyone yet: a referral still pending; does not opt in)
--   pattern    Omar and Pia: two members who only read each other, every day, for two weeks: the reciprocal pattern
--              the engine's own integrity rules flag (the closed cluster rule under the revised engine, the view ring
--              otherwise), so the founder dashboard's integrity section has a real case to show.
--
-- How the history is made, and the one documented backdating. A relationship's multiplier counts its active months
-- (3 distinct Toronto days of qualified engagement in each rolling 30-day period), so months of history are needed
-- and a run happens in one day. As scripts/db/staging-loyalty-acceptance.sql and the review fixture do, past activity
-- is therefore written with its time: the post (social.posts, created_at in the past), the follow and the Clique join
-- (social.follows, social.clique_members, before the posts read), and the qualified reading exactly as the reading
-- session records it (a sim.reading_qualifications row with its qualified_at), whose own trigger runs the real award
-- (sim.loyalty_award: Clique, new content window, policies, issuance ceilings, review alerts, the view ring and the
-- closed cluster rule all apply). No ledger row, award, hold, flag or multiplier is ever written here: the engine
-- writes them. Points are issued now (the ledger's time), so they count toward this week and month. Nothing is
-- awarded for scrolling: only qualified readings of other members' posts. Everything done now goes through the member
-- functions as the member (their JWT, the authenticated role): profiles, policies, Champions opt-in, follows of the
-- referral joiners, reactions, permanence, a report, a deletion.
--
-- The member launch gate stays exactly as it is: each membership (pg_temp.rd_admit) is given inside this one
-- transaction as open (ops.set_external_access, recorded under 'staging-review-data') -> grant or claim -> close, and
-- nothing is committed unless the gate ends as it began, with its openings and closings paired.
--
-- Waitlist: eight fictional applications imported through the waitlist bridge's own import step
-- (svc_waitlist_import, then svc_waitlist_application_details), pending the founder's decision, each registered in
-- ops.review_waitlist_entries. No invitation is created, and none can be (20270130400000 refuses a wave place or an
-- invitation for a registered application, so the waitlist bridge can never email one).
--
-- Environment: STAGING_FOUNDER_ACCOUNT_ID (the staging launch founder: the database's own proof that this is staging)
-- and, for sign-in-open, STAGING_REVIEW_SIGN_IN_PASSWORD.
\set ON_ERROR_STOP on
\pset footer off
\pset null '-'

\if :{?mode}
\else
  \set mode ''
\endif
\if :{?who}
\else
  \set who ''
\endif
\getenv rd_founder STAGING_FOUNDER_ACCOUNT_ID
\if :{?rd_founder}
\else
  \set rd_founder ''
\endif
\getenv rd_password STAGING_REVIEW_SIGN_IN_PASSWORD
\if :{?rd_password}
\else
  \set rd_password ''
\endif

begin;
set local lock_timeout = '10s';
set local statement_timeout = '900s';
select set_config('rd.mode', :'mode', true) is not null as mode_set,
       set_config('rd.who', :'who', true) is not null as who_set,
       set_config('rd.founder', lower(btrim(:'rd_founder')), true) is not null as founder_set,
       set_config('rd.password_given', (char_length(:'rd_password') >= 16)::text, true) is not null as password_checked \gset

do $$
declare
  v_mode text := current_setting('rd.mode');
  v_who text := current_setting('rd.who');
begin
  if v_mode not in ('check', 'seed', 'remove', 'sign-in-open', 'sign-in-close') then
    raise exception 'refused: set -v mode=check, seed, remove, sign-in-open or sign-in-close';
  end if;
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); review data is for staging only';
  end if;
  if current_setting('rd.founder') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'refused: STAGING_FOUNDER_ACCOUNT_ID is not set to the staging founder''s account id';
  end if;
  if (select s.founder_user_id::text from ops.member_launch_settings s where s.id) is distinct from current_setting('rd.founder') then
    raise exception 'refused: this database''s launch founder is not STAGING_FOUNDER_ACCOUNT_ID, so it is not staging';
  end if;
  if pg_catalog.to_regprocedure('ops.is_review_account(uuid)') is null or pg_catalog.to_regclass('ops.review_waitlist_entries') is null then
    raise exception 'refused: the review registry (20270130300000) is not applied here';
  end if;
  if v_mode = 'sign-in-open' and v_who not in ('hosted', 'founder', 'media') then
    raise exception 'refused: sign-in-open needs -v who=hosted, founder or media';
  end if;
  if v_mode = 'sign-in-close' and v_who not in ('hosted', 'founder', 'media', 'all') then
    raise exception 'refused: sign-in-close needs -v who=hosted, founder, media or all';
  end if;
  if v_mode = 'sign-in-open' and current_setting('rd.password_given') <> 'true' then
    raise exception 'refused: STAGING_REVIEW_SIGN_IN_PASSWORD is not set (at least 16 characters)';
  end if;
  if v_mode in ('seed', 'remove', 'sign-in-open', 'sign-in-close') then
    if not pg_catalog.has_function_privilege('ops.set_external_access(text, boolean, text)', 'execute') then
      raise exception 'refused: the connection is not the database owner';
    end if;
  end if;
end $$;
select set_config('rd.gate_open', (select s.external_access_approved::text from ops.member_launch_settings s where s.id), true) as gate_open_at_start \gset

-- The password (sign-in-open only), hashed as Auth stores it, then forgotten by psql.
select set_config('rd.hash', case when current_setting('rd.mode') = 'sign-in-open'
                                  then extensions.crypt(:'rd_password', extensions.gen_salt('bf', 10)) else '' end, true) is not null as hashed \gset
\unset rd_password

-- ---------------------------------------------------------------------------
-- The cast. slot, key (the registry label review-NN), username, display name, role (creator, fan, both), cohort,
-- account age in days, cadence (days between posts, 0.5 = twice a day; 0 = never posts), the day the member stops (0 = still active),
-- topics, bio, Champions opt-in, policies accepted, how they joined (grant, or referral through another slot).
create temp table rd_cast (
  slot integer primary key, username text, display text, role text, cohort text, age_days integer, cadence numeric,
  lapsed_days integer, topics text[], bio text, opt_in boolean, accepts boolean, referred_by integer, hue text
) on commit drop;
insert into rd_cast values
  (1,  'ada_okafor',   'Ada Okafor',    'creator', 'creator', 430, 3,  0, '{food,family}',      'Weeknight West African cooking from a very small Toronto kitchen. Jollof opinions are free.', true, true, null, '#c2410c'),
  (2,  'bola_beats',   'Bola Adeyemi',  'creator', 'creator', 275, 4,  0, '{music}',            'Afrobeats producer. I post one loop a week and the story behind it.', true, true, null, '#7c3aed'),
  (3,  'chidi_builds', 'Chidi Nwosu',   'creator', 'creator', 140, 5,  0, '{tech,learning}',    'Software developer explaining one small tech idea at a time. No jargon, promise.', true, true, null, '#0369a1'),
  (4,  'dayo_moves',   'Dayo Martins',  'both',    'creator', 60,  4,  0, '{fitness,wellness}', 'Coach. Ten-minute workouts for people with jobs. I also read everything Ada cooks.', true, true, null, '#15803d'),
  (5,  'efe_draws',    'Efe Johnson',   'creator', 'creator', 16,  2,  0, '{art}',              'Illustrator. New here: posting a sketch every couple of days.', true, true, null, '#be185d'),
  (6,  'femi_jokes',   'Femi Cole',     'both',    'creator', 100, 10, 0, '{comedy}',           'Stand-up on weekends, terrible puns on weekdays.', false, true, null, '#a16207'),
  (7,  'gita_reads',   'Gita Raman',    'fan',     'fan',     400, 0,  0, '{food,music,tech}',  'Here for good food, good music and good explanations.', true, true, null, '#0f766e'),
  (8,  'hana_k',       'Hana Kim',      'fan',     'fan',     210, 0,  0, '{fitness,art,food}', 'Nurse on nights. I read on my breaks.', true, true, null, '#4338ca'),
  (9,  'ike_obi',      'Ike Obi',       'fan',     'fan',     125, 0,  0, '{music,tech}',       'Student. Mostly lurking, sometimes saving.', true, true, null, '#b91c1c'),
  (10, 'jide_b',       'Jide Bello',    'fan',     'fan',     65,  0,  0, '{food,art}',         'Trying new recipes badly.', true, true, null, '#0e7490'),
  (11, 'kemi_ade',     'Kemi Adeyemi',  'fan',     'fan',     310, 0,  90, '{food,tech}',       'Busy season. Back soon.', false, true, null, '#9333ea'),
  (12, 'lola_grant',   'Lola Grant',    'fan',     'fan',     4,   0,  0, '{food,music}',       'Gita told me about this place.', true, true, 7, '#ea580c'),
  (13, 'musa_i',       'Musa Ibrahim',  'fan',     'fan',     0,   0,  0, '{sports}',           'Just joined.', false, true, 8, '#4d7c0f'),
  (14, 'omar_t',       'Omar Tahir',    'both',    'creator', 45,  0.5, 0, '{gaming}',           'Speedruns and hot takes.', false, true, null, '#334155'),
  (15, 'pia_l',        'Pia Laine',     'both',    'creator', 45,  0.5, 0, '{gaming}',           'Speedruns, mostly Omar''s.', false, true, null, '#475569');

-- Who reads whom: fan slot, creator slot, days ago the Clique join happened, the share of the creator's posts read.
create temp table rd_reads (fan integer, creator integer, since_days integer, pct integer, primary key (fan, creator)) on commit drop;
insert into rd_reads values
  -- Gita: one relationship at each multiplier tier (12, 8, 4, 2 and 1 active months).
  (7, 1, 380, 100), (7, 2, 250, 100), (7, 3, 125, 100), (7, 4, 45, 100), (7, 5, 14, 100),
  -- Hana: five creators, reading most of what they post.
  (8, 1, 200, 70), (8, 2, 150, 70), (8, 4, 50, 80), (8, 5, 14, 60), (8, 3, 90, 40),
  -- Ike, moderate.
  (9, 2, 120, 45), (9, 3, 110, 45),
  -- Jide: light. (A member who has not accepted the required documents cannot be a member at all: the membership
  -- trigger ops.member_access_requires_policies refuses one, so every review member accepts them.)
  (10, 1, 60, 20), (10, 5, 14, 20),
  -- Kemi: lapsed 90 days ago.
  (11, 1, 300, 60), (11, 3, 130, 60),
  -- Dayo and Femi support too.
  (4, 1, 55, 100), (4, 2, 55, 60), (6, 3, 95, 50),
  -- Omar and Pia: only each other.
  (14, 15, 15, 100), (15, 14, 15, 100);

-- One post line per creator, rotated (realistic, short, single paragraph).
create temp table rd_lines (slot integer, n integer, body text, primary key (slot, n)) on commit drop;
insert into rd_lines values
  (1, 0, 'Tonight: smoky party jollof in one pot. The trick is letting the bottom catch, just a little.'),
  (1, 1, 'Egusi with spinach for the week. Freezes beautifully, reheats even better.'),
  (1, 2, 'Plantain three ways, ranked. Fight me in the comments.'),
  (1, 3, 'Suya spice from scratch: peanuts, ginger, chili, patience.'),
  (1, 4, 'Pepper soup for a cold Toronto evening. Goat or catfish, your call.'),
  (1, 5, 'Puff-puff, the lazy way. No stand mixer needed.'),
  (2, 0, 'New loop: log drum, shaker, a guitar line I hummed on the subway.'),
  (2, 1, 'Why I record claps in the bathroom. The tiles do the reverb for free.'),
  (2, 2, 'Breaking down a groove I love: where the kick sits, and why it does not move.'),
  (2, 3, 'Sampled my mum laughing. Do not tell her.'),
  (2, 4, 'Late night session: slowed everything to 98 bpm and it finally breathed.'),
  (3, 0, 'What an API actually is, explained with a restaurant menu.'),
  (3, 1, 'Passwords versus passkeys in two minutes.'),
  (3, 2, 'Why your phone gets slower: it is usually storage, not age.'),
  (3, 3, 'Git in one picture: snapshots, not changes.'),
  (3, 4, 'The cloud is someone else''s computer. Here is whose.'),
  (4, 0, 'Ten minutes, no equipment: squats, push-ups, plank. Repeat twice.'),
  (4, 1, 'Desk stretches you can do during a meeting with your camera on.'),
  (4, 2, 'Rest days count. Here is what I do on mine.'),
  (4, 3, 'Stairs workout for apartment people.'),
  (5, 0, 'Morning sketch: the streetcar in the rain.'),
  (5, 1, 'Ink study of hands. Hands are hard.'),
  (5, 2, 'Colour test for a bigger piece, warm against cool.'),
  (6, 0, 'I told my plants a joke. Two of them wilted.'),
  (6, 1, 'Open mic report: one laugh, one cough, one very loud chair.'),
  (14, 0, 'New personal best, any percent. Splits below.'),
  (14, 1, 'Route change idea for level four. Pia will hate it.'),
  (15, 0, 'Omar''s route is wrong and here is why.'),
  (15, 1, 'Practice night: forty resets, one clean run.');

-- ---------------------------------------------------------------------------
-- Helpers (this session only).

-- A review member's account id from the registry, by slot (null until made).
create function pg_temp.rd_id(p_slot integer) returns uuid language sql stable as $$
  select r.user_id from ops.review_accounts r where r.label = 'review-' || pg_catalog.lpad(p_slot::text, 2, '0') $$;

-- Runs one statement as the member (their JWT, the authenticated role) and returns its single value as jsonb.
create function pg_temp.rd_as(p_member uuid, p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', p_member, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute 'select to_jsonb(x) from (' || p_sql || ') s(x)' into v;
  reset role;
  perform pg_catalog.set_config('request.jwt.claims', '', true);
  return v;
exception when others then
  reset role;
  perform pg_catalog.set_config('request.jwt.claims', '', true);
  raise;
end $$;
-- The same, answering the refusal instead of raising it (for steps a switch or a rule may refuse; reported).
create function pg_temp.rd_try(p_member uuid, p_sql text) returns jsonb language plpgsql as $$
begin
  return pg_temp.rd_as(p_member, p_sql);
exception when others then
  return pg_catalog.jsonb_build_object('refused', sqlerrm);
end $$;
create temp table rd_notes (n bigint generated always as identity, note text) on commit drop;
create function pg_temp.rd_note(p_note text) returns void language sql as $$ insert into rd_notes (note) values (p_note) $$;

-- Membership for a registered review account: opened, granted (or claimed through a referral link as the member),
-- closed, inside this transaction. The one place this script opens the launch gate.
create function pg_temp.rd_admit(p_id uuid, p_cohort text, p_code text) returns text language plpgsql as $$
declare
  v_open boolean;
  v_out text;
begin
  if not ops.is_review_account(p_id) or p_cohort not in ('creator', 'fan')
     or exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id = p_id) then
    raise exception 'refused: membership may be given only to a registered review account, as a creator or a fan';
  end if;
  -- Locks the settings row: no other change to the gate can interleave.
  select s.external_access_approved into v_open from ops.member_launch_settings s where s.id for update;
  if not v_open then
    perform ops.set_external_access('staging-review-data', true, 'APPROVE EXTERNAL MEMBER ACCESS');
  end if;
  if p_code is null then
    perform ops.grant_member_access(p_id, p_cohort, 'staging-review-data', null, 'SP-PRODUCT-005 Staging review member');
    v_out := 'active';
  else
    v_out := pg_temp.rd_as(p_id, pg_catalog.format('select public.app_claim_access(%L, true, %L)', p_code, 'adult-v1')) #>> '{}';
  end if;
  if not v_open then
    perform ops.set_external_access('staging-review-data', false);
  end if;
  if (select s.external_access_approved from ops.member_launch_settings s where s.id) is distinct from v_open then
    raise exception 'the launch gate did not return to its state; nothing was changed';
  end if;
  return v_out;
end $$;

-- A review account, made as a registration makes one: registered first, then the Auth row (the required documents
-- accepted in its sign-up metadata unless p_accepts is false), its email identity, membership, the adult
-- confirmation, its name and profile, through the member functions.
create function pg_temp.rd_member(c rd_cast) returns uuid language plpgsql as $$
declare
  v_id uuid := pg_temp.rd_id(c.slot);
  v_email text := 'review-' || pg_catalog.lpad(c.slot::text, 2, '0') || '@sp005-review.invalid';
  v_cols text := 'id, email, email_confirmed_at, raw_user_meta_data, created_at';
  v_vals text;
  v_code text;
  v_claim text;
  x record;
begin
  if v_id is not null then
    return v_id;
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = v_email) then
    raise exception 'refused: % exists but is not registered as a review account', v_email;
  end if;
  v_id := pg_catalog.gen_random_uuid();
  insert into ops.review_accounts (user_id, label, created_by, reason)
  values (v_id, 'review-' || pg_catalog.lpad(c.slot::text, 2, '0'), 'staging-review-data', 'SP-PRODUCT-005 Staging review member (fictional)');
  v_vals := pg_catalog.format('%L, %L, now(), %L, now() - make_interval(days => %s)', v_id, v_email,
    pg_catalog.jsonb_build_object('display_name', c.display)
    || case when c.accepts then coalesce((select pg_catalog.jsonb_build_object('policies_accepted',
                     pg_catalog.jsonb_object_agg(r.document, r.version) || '{"wording": "sp005-review"}'::jsonb)
                   from ops.policy_requirements r having count(*) > 0), '{}'::jsonb) else '{}'::jsonb end,
    c.age_days);
  for x in select y.col, y.val from (values
      ('instance_id', pg_catalog.quote_literal('00000000-0000-0000-0000-000000000000')),
      ('aud', '''authenticated'''), ('role', '''authenticated'''),
      ('raw_app_meta_data', pg_catalog.quote_literal('{"provider": "email", "providers": ["email"]}')),
      ('encrypted_password', ''''''), ('updated_at', 'now()'),
      ('confirmation_token', ''''''), ('recovery_token', ''''''), ('email_change_token_new', ''''''),
      ('email_change_token_current', ''''''), ('email_change', ''''''), ('phone_change', ''''''),
      ('phone_change_token', ''''''), ('reauthentication_token', '''''')) y(col, val)
    where exists (select 1 from information_schema.columns i
                  where i.table_schema = 'auth' and i.table_name = 'users' and i.column_name = y.col and i.is_generated = 'NEVER') loop
    v_cols := v_cols || ', ' || x.col;
    v_vals := v_vals || ', ' || x.val;
  end loop;
  execute pg_catalog.format('insert into auth.users (%s) values (%s)', v_cols, v_vals);
  if pg_catalog.to_regclass('auth.identities') is not null then
    v_cols := 'user_id, identity_data, provider';
    v_vals := pg_catalog.format('%L, %L, %L', v_id,
                pg_catalog.jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email');
    for x in select y.col, y.val from (values
        ('provider_id', pg_catalog.quote_literal(v_id::text)), ('created_at', 'now()'), ('updated_at', 'now()')) y(col, val)
      where exists (select 1 from information_schema.columns i
                    where i.table_schema = 'auth' and i.table_name = 'identities' and i.column_name = y.col and i.is_generated = 'NEVER') loop
      v_cols := v_cols || ', ' || x.col;
      v_vals := v_vals || ', ' || x.val;
    end loop;
    execute pg_catalog.format('insert into auth.identities (%s) values (%s)', v_cols, v_vals);
  end if;
  if c.referred_by is not null then
    -- Joined through the referrer's own link, claimed as the member (the real registration path).
    v_code := pg_temp.rd_as(pg_temp.rd_id(c.referred_by), 'select public.app_my_referral_link()') #>> '{}';
    v_claim := pg_temp.rd_admit(v_id, c.cohort, v_code);
    if v_claim <> 'active' then
      -- Self-service registration is closed here (the founder's setting, not changed): membership is given, and the
      -- referral registration recorded exactly as a claim writes it (the review fixture's documented precedent).
      perform pg_temp.rd_note(pg_catalog.format('%s joined through the referral link with registration %s: membership given and the referral registration recorded as a claim writes it', c.display, v_claim));
      perform pg_temp.rd_admit(v_id, c.cohort, null);
      insert into ops.registrations (user_id, link_id, kind, referrer_id, cohort, account_created_at)
      select v_id, l.id, 'referral', l.owner_id, c.cohort, (select u.created_at from auth.users u where u.id = v_id)
      from ops.registration_links l where l.code = v_code
      on conflict do nothing;
      update ops.registration_links set uses = uses + 1 where code = v_code;
    end if;
  else
    perform pg_temp.rd_admit(v_id, c.cohort, null);
  end if;
  if not exists (select 1 from ops.age_attestations a where a.user_id = v_id) then
    perform pg_temp.rd_as(v_id, $q$select public.app_attest_adult('adult-v1')$q$);
  end if;
  perform pg_temp.rd_as(v_id, pg_catalog.format('select public.app_set_profile(%L, %L)', c.username, c.display));
  perform pg_temp.rd_try(v_id, pg_catalog.format('select public.app_set_profile_details(%L, %L, null, %L::text[])', c.role, c.bio, c.topics));
  return v_id;
end $$;

-- A deterministic request id for one action (the same on every run, so a member function sees a replay).
create function pg_temp.rd_req(p_what text) returns uuid language sql immutable as $$
  select pg_catalog.md5('sp005-review-data:' || p_what)::uuid $$;

-- A past post by a review creator (fixture history, as the loyalty acceptance writes it).
create function pg_temp.rd_past_post(p_slot integer, p_n integer, p_at timestamptz) returns uuid language sql as $$
  insert into social.posts (author_id, body, created_at)
  select pg_temp.rd_id(p_slot), l.body || ' (' || pg_catalog.to_char(p_at at time zone 'America/Toronto', 'FMDay FMMonth FMDD') || ')', p_at
  from rd_lines l where l.slot = p_slot and l.n = p_n % (select count(*) from rd_lines x where x.slot = p_slot)
  returning id $$;

-- A qualified reading recorded as the reading session records it, at p_at; its trigger runs the real award.
create function pg_temp.rd_read(p_member uuid, p_post uuid, p_at timestamptz) returns void language sql as $$
  insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
  select p_member, s.id, s.author_id, 'text', 'reading', pg_catalog.gen_random_uuid(), r.version,
         sim.reading_required_ms(r, 'text', s.body), sim.reading_required_ms(r, 'text', s.body) + 2000, p_at
  from social.posts s cross join lateral (select * from sim.reading_rules_current()) r
  where s.id = p_post and s.author_id <> p_member
  on conflict (member_id, post_id) do nothing $$;

-- Whether this fan reads this post (a stable choice by the fan's share).
create function pg_temp.rd_reads_it(p_fan integer, p_post uuid, p_pct integer) returns boolean language sql immutable as $$
  select (abs(pg_catalog.hashtext(p_fan::text || ':' || p_post::text)) % 100) < p_pct $$;

-- ---------------------------------------------------------------------------
-- Seed.
select current_setting('rd.mode') = 'seed' as rd_seed \gset
\if :rd_seed
do $$
declare
  c rd_cast;
  r rd_reads;
  v_id uuid;
  v_post uuid;
  v_at timestamptz;
  v_first boolean := not exists (select 1 from ops.review_accounts);
  v_week integer := (extract(epoch from pg_catalog.now()) / 604800)::integer;
  k integer;
  v_n integer;
  v_res jsonb;
begin
  if not (ops.feature_on('reading_sessions') and ops.feature_on('clique_loyalty')) then
    raise exception 'refused: reading_sessions and clique_loyalty must both be on (Connection Points come only from qualified readings)';
  end if;

  -- 1. The members.
  for c in select * from rd_cast order by slot loop
    perform pg_temp.rd_member(c);
  end loop;

  -- 2. History (first run only): follows and Clique joins, then posts and readings over the months.
  if v_first then
    for r in select * from rd_reads loop
      insert into social.follows (follower_id, creator_id, followed_at)
      values (pg_temp.rd_id(r.fan), pg_temp.rd_id(r.creator), pg_catalog.now() - pg_catalog.make_interval(days => r.since_days) - interval '1 hour')
      on conflict do nothing;
      insert into social.clique_members (fan_id, creator_id, added_at)
      select pg_temp.rd_id(r.fan), pg_temp.rd_id(r.creator), pg_catalog.now() - pg_catalog.make_interval(days => r.since_days)
      where not exists (select 1 from social.clique_members m where m.fan_id = pg_temp.rd_id(r.fan) and m.creator_id = pg_temp.rd_id(r.creator) and m.removed_at is null);
    end loop;
    for c in select * from rd_cast where cadence > 0 order by slot loop
      k := 0;
      -- From the account's start (or the earliest reader's join) to yesterday, one post every cadence days.
      v_at := pg_catalog.now() - pg_catalog.make_interval(days => least(c.age_days - 1,
                coalesce((select max(x.since_days) from rd_reads x where x.creator = c.slot), c.age_days - 1))) + interval '2 hours';
      while v_at < pg_catalog.now() - interval '1 day' loop
        v_post := pg_temp.rd_past_post(c.slot, k, v_at);
        for r in select * from rd_reads x where x.creator = c.slot order by x.fan loop
          if v_at > pg_catalog.now() - pg_catalog.make_interval(days => r.since_days)
             and (select l.lapsed_days from rd_cast l where l.slot = r.fan) * interval '1 day' < pg_catalog.now() - v_at
             and pg_temp.rd_reads_it(r.fan, v_post, r.pct) then
            -- Read a few hours later (varied by reader), never in the future.
            perform pg_temp.rd_read(pg_temp.rd_id(r.fan), v_post,
                                    least(v_at + pg_catalog.make_interval(hours => 2 + (r.fan * 5) % 20), pg_catalog.now() - interval '1 minute'));
          end if;
        end loop;
        k := k + 1;
        v_at := v_at + c.cadence * interval '1 day';
      end loop;
    end loop;
    -- Kemi's lapse: still listed, nothing read in the last 90 days (handled by lapsed_days above).
  end if;

  -- 3. This week's posts (every run): each active creator posts one new post through the app now, rotated by week,
  -- and the readers who are still active read it (qualified now).
  for c in select * from rd_cast where cadence > 0 and lapsed_days = 0 order by slot loop
    v_id := pg_temp.rd_id(c.slot);
    v_res := pg_temp.rd_try(v_id, pg_catalog.format('select public.app_create_post(%L, %L::uuid, null)',
               (select l.body || ' (week of ' || pg_catalog.to_char(pg_catalog.date_trunc('week', pg_catalog.now() at time zone 'America/Toronto'), 'FMMonth FMDD') || ')' from rd_lines l where l.slot = c.slot
                and l.n = v_week % (select count(*) from rd_lines x where x.slot = c.slot)),
               pg_temp.rd_req('week:' || v_week || ':' || c.slot)));
    if v_res ? 'refused' then
      perform pg_temp.rd_note(pg_catalog.format('%s''s post this week was refused (%s)', c.display, v_res ->> 'refused'));
      continue;
    end if;
    v_post := (select s.id from social.posts s where s.author_id = v_id and s.client_request_id = pg_temp.rd_req('week:' || v_week || ':' || c.slot));
    for r in select * from rd_reads x where x.creator = c.slot and (select l.lapsed_days from rd_cast l where l.slot = x.fan) = 0 order by x.fan loop
      if pg_temp.rd_reads_it(r.fan, v_post, r.pct) then
        perform pg_temp.rd_read(pg_temp.rd_id(r.fan), v_post, pg_catalog.now());
      end if;
    end loop;
  end loop;

  -- 4. The referral joiners, now, through the app: Lola follows Ada and Bola and keeps them in her Clique (her first
  -- follow qualifies Gita's referral, pending the founder's review) and reads their latest posts; Musa follows no one.
  v_id := pg_temp.rd_id(12);
  foreach k in array array[1, 2] loop
    perform pg_temp.rd_try(v_id, pg_catalog.format('select public.app_follow(%L, %L)', pg_temp.rd_id(k), 'profile'));
    perform pg_temp.rd_try(v_id, pg_catalog.format('select public.app_clique_add(%L)', pg_temp.rd_id(k)));
    for v_post in select s.id from social.posts s where s.author_id = pg_temp.rd_id(k) and s.deleted_at is null
                  and s.created_at > pg_catalog.now() - interval '6 days'
                  and not exists (select 1 from social.reactions x where x.post_id = s.id) order by s.created_at loop
      perform pg_temp.rd_read(v_id, v_post, pg_catalog.now());
    end loop;
  end loop;

  -- 5. Documents and Champions, as each member: the documents now required (every review member accepts them), then the
  -- Champions choice.
  for c in select * from rd_cast order by slot loop
    v_id := pg_temp.rd_id(c.slot);
    if c.accepts and exists (select 1 from ops.policy_requirements) then
      perform pg_temp.rd_try(v_id, pg_catalog.format('select public.app_accept_current_policies(%L, %L::jsonb)', 'sp005-review',
                (select pg_catalog.jsonb_object_agg(x.document, x.version) from ops.policy_requirements x)));
    end if;
    v_res := pg_temp.rd_try(v_id, pg_catalog.format('select public.app_champions_set_show(%L)', c.opt_in));
    if v_res ? 'refused' then
      perform pg_temp.rd_note(pg_catalog.format('Champions choice for %s refused (%s)', c.display, v_res ->> 'refused'));
    end if;
  end loop;

  -- 6. Reactions (first run only; each step reports a refusal instead of failing).
  if v_first then
    -- Dayo keeps reactions when he deletes a post; Bola reacts to Dayo's latest post and accepts permanence; Dayo then
    -- deletes the original, so the reaction stays with its original marked deleted by its creator.
    perform pg_temp.rd_try(pg_temp.rd_id(4), 'select public.app_set_reaction_persistence(true)');
    v_post := (select s.id from social.posts s where s.author_id = pg_temp.rd_id(4) and s.deleted_at is null order by s.created_at desc limit 1);
    v_res := pg_temp.rd_try(pg_temp.rd_id(2), pg_catalog.format('select public.app_create_reaction(%L, %L, %L::uuid)', v_post,
               'Did this between sessions and my legs are still shaking. Respect.', pg_temp.rd_req('reaction:deleted-original')));
    if v_res ? 'refused' then
      perform pg_temp.rd_note('The reaction to a deleted original was refused (' || (v_res ->> 'refused') || ')');
    else
      perform pg_temp.rd_try(pg_temp.rd_id(2), pg_catalog.format('select public.app_accept_reaction_permanence(%L, %L::uuid)', v_post, pg_temp.rd_req('reaction:deleted-original')));
      perform pg_temp.rd_read(pg_temp.rd_id(7), (v_res #>> '{}')::uuid, pg_catalog.now());
      v_res := pg_temp.rd_try(pg_temp.rd_id(4), pg_catalog.format('select public.app_delete_post(%L)', v_post));
      if v_res ? 'refused' then
        perform pg_temp.rd_note('Deleting the original was refused (' || (v_res ->> 'refused') || ')');
      end if;
    end if;
    -- Ada reacts to Chidi's latest post (an original that stays).
    v_post := (select s.id from social.posts s where s.author_id = pg_temp.rd_id(3) and s.deleted_at is null order by s.created_at desc limit 1);
    v_res := pg_temp.rd_try(pg_temp.rd_id(1), pg_catalog.format('select public.app_create_reaction(%L, %L, %L::uuid)', v_post,
               'This is how I finally understood why my recipe site was so slow.', pg_temp.rd_req('reaction:kept-original')));
    if v_res ? 'refused' then
      perform pg_temp.rd_note('The reaction to a kept original was refused (' || (v_res ->> 'refused') || ')');
    else
      perform pg_temp.rd_read(pg_temp.rd_id(7), (v_res #>> '{}')::uuid, pg_catalog.now());
      perform pg_temp.rd_read(pg_temp.rd_id(8), (v_res #>> '{}')::uuid, pg_catalog.now());
    end if;
    -- Bola's sequenced reaction to Ada's latest post, with a line of text that mentions Gita.
    v_post := (select s.id from social.posts s where s.author_id = pg_temp.rd_id(1) and s.deleted_at is null order by s.created_at desc limit 1);
    v_res := pg_temp.rd_try(pg_temp.rd_id(2), pg_catalog.format('select public.app_create_sequenced_reaction(%L, %L, %L::uuid, %L::jsonb)', v_post,
               'Cooking-session soundtrack, take two.', pg_temp.rd_req('reaction:sequenced-mention'),
               pg_catalog.jsonb_build_array(
                 pg_catalog.jsonb_build_object('placement', 'before', 'text', '@gita_reads you asked for the playlist, here it is.'),
                 pg_catalog.jsonb_build_object('placement', 'after', 'text', 'Ada, the second pot is all yours.'))));
    if v_res ? 'refused' then
      perform pg_temp.rd_note('The sequenced reaction with a mention was refused (' || (v_res ->> 'refused') || ')');
    else
      perform pg_temp.rd_read(pg_temp.rd_id(7), (v_res #>> '{}')::uuid, pg_catalog.now());
    end if;
    -- Hana reports one of Femi's posts (the founder may hide it from the moderation queue, to see a removed original).
    v_post := (select s.id from social.posts s where s.author_id = pg_temp.rd_id(6) and s.deleted_at is null order by s.created_at desc limit 1);
    v_res := pg_temp.rd_try(pg_temp.rd_id(3), pg_catalog.format('select public.app_create_reaction(%L, %L, %L::uuid)', v_post,
               'The chair deserved its own set.', pg_temp.rd_req('reaction:reported-original')));
    v_res := pg_temp.rd_try(pg_temp.rd_id(8), pg_catalog.format('select public.app_report(%L, %L, %L, %L)', 'post', v_post, 'other',
               'Staging review data: a report for the founder to try the moderation queue (fictional).'));
    if v_res ? 'refused' then
      perform pg_temp.rd_note('The report of Femi''s post was refused (' || (v_res ->> 'refused') || ')');
    end if;
  end if;

  -- 7. Waitlist applications (first run only): imported as the waitlist bridge imports them, pending.
  if not exists (select 1 from ops.review_waitlist_entries) then
    create temp table rd_apps (n integer, id uuid, intent text, grp text, platform text, band text, participation text,
                               size text, freq text, heard text, interests text[], motivation text, days integer) on commit drop;
    insert into rd_apps
    select a.n, pg_catalog.gen_random_uuid(), a.intent, a.grp, a.platform, a.band, a.participation, a.size, a.freq, a.heard, a.interests, a.motivation, a.days
    from (values
      (1, 'create', 'active_creator', 'tiktok', '1k_10k', 'creating', '5k_10k', 'several_weekly', 'creator', '{food}'::text[], 'My audience wants a place where supporting me is not just likes.', 20),
      (2, 'create', 'active_creator', 'youtube', '10k_100k', 'both', '10k_50k', 'weekly', 'social_media', '{tech,learning}', 'I explain tech for beginners and want closer relationships with regulars.', 17),
      (3, 'discover', 'supporter', null, null, 'supporting', null, null, 'friend', '{music,film}', 'A friend says it feels calmer than other apps.', 14),
      (4, 'both', 'aspiring_creator', 'instagram', 'under_1k', 'both', 'under_1k', 'occasionally', 'friend', '{art}', 'I draw and want to start sharing.', 11),
      (5, 'discover', 'supporter', null, null, 'supporting', null, null, 'search', '{fitness,wellness}', 'Looking for creators I actually want to support.', 9),
      (6, 'create', 'active_creator', 'podcast', '1k_10k', 'creating', '1k_5k', 'weekly', 'news', '{money}', 'Small business podcast, looking for engaged listeners.', 6),
      (7, 'discover', 'supporter', null, null, 'exploring', null, null, 'social_media', '{comedy,gaming}', 'Curious.', 3),
      (8, 'both', 'aspiring_creator', 'x', 'under_1k', 'both', 'under_1k', 'monthly', 'event', '{books}', 'I write short fiction and want readers who stay.', 1)
    ) a(n, intent, grp, platform, band, participation, size, freq, heard, interests, motivation, days);
    insert into ops.review_waitlist_entries (entry_id, label, created_by, reason)
    select a.id, 'review-w' || pg_catalog.lpad(a.n::text, 2, '0'), 'staging-review-data', 'SP-PRODUCT-005 Staging review application (fictional)' from rd_apps a;
    v_res := public.svc_waitlist_import((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
               'waitlist_id', a.id, 'email', 'applicant-' || pg_catalog.lpad(a.n::text, 2, '0') || '@sp005-review.invalid',
               'joined_at', pg_catalog.now() - pg_catalog.make_interval(days => a.days),
               'verified_at', pg_catalog.now() - pg_catalog.make_interval(days => a.days) + interval '10 minutes',
               'consent_version', 'waitlist-v1', 'consented_at', pg_catalog.now() - pg_catalog.make_interval(days => a.days),
               'groups', pg_catalog.jsonb_build_array(a.grp), 'intent', a.intent, 'platform', a.platform, 'audience_band', a.band,
               'introduced_by_creator', false, 'source', 'sp005-review')) from rd_apps a));
    perform public.svc_waitlist_application_details((select pg_catalog.array_agg(a.id) from rd_apps a),
              (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                 'waitlist_id', a.id, 'country', 'CA', 'participation', a.participation, 'content_interests', pg_catalog.to_jsonb(a.interests),
                 'motivation', a.motivation, 'feedback_willing', 'yes', 'audience_size', a.size, 'publishing_frequency', a.freq,
                 'heard_via', a.heard)) from rd_apps a));
    if (v_res ->> 'imported')::integer <> 8 then
      perform pg_temp.rd_note(pg_catalog.format('Only %s of 8 review applications were imported', v_res ->> 'imported'));
    end if;
  end if;

  -- 8. Champions refreshed as the scheduled step does (only while the leaderboard is on).
  if ops.feature_on('community_champions') then
    perform sim.champions_refresh();
  end if;
  for v_res in select pg_catalog.to_jsonb(n.note) from rd_notes n order by n.n loop
    raise notice 'NOTE: %', v_res #>> '{}';
  end loop;
end $$;
\endif

-- ---------------------------------------------------------------------------
-- Sign-in (open or close), for the designated accounts only.
select current_setting('rd.mode') in ('sign-in-open', 'sign-in-close') as rd_sign_in \gset
\if :rd_sign_in
do $$
declare
  v_open boolean := current_setting('rd.mode') = 'sign-in-open';
  v_who text := current_setting('rd.who');
  v_n integer;
begin
  if v_open then
    update auth.users u
    set encrypted_password = current_setting('rd.hash'),
        raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || pg_catalog.jsonb_build_object('sp005_review_sign_in', v_who),
        updated_at = pg_catalog.now()
    from ops.review_accounts r
    where r.user_id = u.id
      and case v_who when 'hosted' then r.label = 'review-07'
                     when 'founder' then r.label = 'review-08'
                     else coalesce(u.raw_app_meta_data ->> 'sp005_review_sign_in', '') in ('', 'media') end;
  else
    update auth.users u
    set encrypted_password = '',
        raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) - 'sp005_review_sign_in',
        updated_at = pg_catalog.now()
    from ops.review_accounts r
    where r.user_id = u.id and (v_who = 'all' or u.raw_app_meta_data ->> 'sp005_review_sign_in' = v_who);
  end if;
  get diagnostics v_n = row_count;
  perform pg_catalog.set_config('rd.sign_in_count', v_n::text, true);
  if v_open and v_n = 0 then
    raise exception 'refused: no review account to open (seed the review data first)';
  end if;
end $$;
\endif

-- ---------------------------------------------------------------------------
-- Remove: through the registry only.
select current_setting('rd.mode') = 'remove' as rd_remove \gset
\if :rd_remove
do $$
declare
  x record;
  e jsonb;
  v_key text;
  v_recognition integer;
  v_eligible integer;
  v_n integer;
begin
  for x in select r.user_id as id from ops.review_accounts r join auth.users u on u.id = r.user_id loop
    -- Their profile pictures and covers, recorded for the storage cleanup as a failed step's file would be.
    perform public.svc_avatar_orphan(a.path, 'review data removed') from social.avatars a where a.user_id = x.id;
    -- The same simulated balance closure as a founder account deletion (as the review fixture's remove does).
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
            'staging-review-data');
  end loop;
  -- Reports made by or about a review account (fictional; not under a legal hold) go with them.
  delete from ops.content_reports c using ops.review_accounts r
  where (c.reporter_id = r.user_id or c.target_owner_id = r.user_id) and not c.legal_hold;
  -- The accounts (Auth's cascade and the deletion register trigger, as an account deletion: posts, reactions, follows,
  -- Clique, readings, awards, the loyalty ledger and uploads, whose files are queued for deletion).
  delete from auth.users u using ops.review_accounts r where r.user_id = u.id;
  get diagnostics v_n = row_count;
  perform pg_catalog.set_config('rd.removed_accounts', v_n::text, true);
  -- The applications (and any invitation made from one since).
  delete from ops.invitations i using ops.review_waitlist_entries r where i.waitlist_id = r.entry_id and i.accepted_at is null;
  delete from ops.waitlist_wave_members m using ops.review_waitlist_entries r where m.waitlist_id = r.entry_id;
  delete from ops.waitlist_review w using ops.review_waitlist_entries r where w.waitlist_id = r.entry_id;
  get diagnostics v_n = row_count;
  perform pg_catalog.set_config('rd.removed_applications', v_n::text, true);
  delete from ops.review_accounts;
  delete from ops.review_waitlist_entries;
  -- Proof: nothing is left.
  if exists (select 1 from auth.users u where u.email like '%@sp005-review.invalid')
     or exists (select 1 from ops.waitlist_review w where w.email like '%@sp005-review.invalid')
     or exists (select 1 from ops.invitations i where i.email like '%@sp005-review.invalid' and i.accepted_at is null)
     or exists (select 1 from ops.review_accounts) or exists (select 1 from ops.review_waitlist_entries) then
    raise exception 'review data is still there after removal; nothing was changed';
  end if;
end $$;
\endif

-- ---------------------------------------------------------------------------
-- Before anything is committed: the launch gate is exactly as it began, this script's recorded switches come in
-- open-then-close pairs, every membership it gave belongs to a registered review account as a creator or a fan, and
-- no registered account is the founder, a tester, an administrator or a managed account.
do $$
begin
  if (select s.external_access_approved::text from ops.member_launch_settings s where s.id) is distinct from current_setting('rd.gate_open') then
    raise exception 'FAIL: the launch gate is not as it began; nothing was changed';
  end if;
  if (select count(*) filter (where e.action = 'external_access_opened') - count(*) filter (where e.action = 'external_access_closed')
      from ops.member_launch_events e where e.actor = 'staging-review-data') <> 0 then
    raise exception 'FAIL: an opening of the launch gate by the review data has no matching closing; nothing was changed';
  end if;
  if exists (select 1 from ops.member_access a where a.updated_by = 'staging-review-data'
             and (a.cohort not in ('creator', 'fan') or not ops.is_review_account(a.user_id))) then
    raise exception 'FAIL: a membership given by the review data is outside its registered accounts; nothing was changed';
  end if;
  if exists (select 1 from ops.review_accounts r
             where exists (select 1 from ops.member_access a where a.user_id = r.user_id and a.cohort not in ('creator', 'fan'))
                or exists (select 1 from ops.admins x where x.user_id = r.user_id) or ops.is_managed(r.user_id)) then
    raise exception 'FAIL: a registered review account is not an ordinary member; nothing was changed';
  end if;
end $$;

select current_setting('rd.mode') in ('seed', 'remove', 'sign-in-open', 'sign-in-close') as rd_commit \gset
\if :rd_commit
commit;
\else
rollback;
\endif

-- ---------------------------------------------------------------------------
-- Report (read only): counts and states, never an email, password or id.
select (select count(*) from ops.review_accounts) as rd_accounts,
       (select count(*) from ops.review_waitlist_entries) as rd_applications,
       (select count(*) from social.posts s join ops.review_accounts r on r.user_id = s.author_id) as rd_posts,
       (select count(*) from social.reactions x join social.posts s on s.id = x.post_id join ops.review_accounts r on r.user_id = s.author_id) as rd_reactions,
       (select count(*) from sim.reading_qualifications q join ops.review_accounts r on r.user_id = q.member_id) as rd_readings,
       (select count(*) from social.champion_preferences c join ops.review_accounts r on r.user_id = c.member_id where c.show_in_champions) as rd_opted_in,
       (select count(*) from ops.review_accounts r where sim.champions_privacy_approved(r.user_id)) as rd_notice_accepted,
       (select coalesce(string_agg(x.document || ' ' || x.version, ', ' order by x.document), 'none') from ops.policy_requirements x) as rd_required,
       (select coalesce(string_agg(v.version, ', ' order by v.version), 'none') from ops.champions_privacy_versions v) as rd_notice_versions,
       (select count(*) from auth.users u join ops.review_accounts r on r.user_id = u.id where coalesce(u.encrypted_password, '') <> '') as rd_sign_in_open,
       (select count(*) from social.avatars a join ops.review_accounts r on r.user_id = a.user_id) as rd_avatars,
       (select count(*) from social.post_media m join social.media_uploads u on u.id = m.upload_id join social.posts s on s.id = m.post_id
          join ops.review_accounts r on r.user_id = s.author_id where u.kind = 'video' and s.deleted_at is null) as rd_videos,
       (select count(distinct g.take_id) from social.take_segments g join social.posts s on s.id = g.take_id join ops.review_accounts r on r.user_id = s.author_id
          where g.upload_id is not null and s.deleted_at is null) as rd_clip_reactions
\gset
select case when :rd_accounts::integer = 15 and :rd_applications::integer = 8 then 'present'
            when :rd_accounts::integer = 0 and :rd_applications::integer = 0 then 'absent' else 'partial' end as rd_state \gset
\echo 'SP005 REVIEW DATA:' :rd_state
\echo 'review accounts' :rd_accounts '| applications' :rd_applications '| posts' :rd_posts '| reactions' :rd_reactions '| qualified readings' :rd_readings
\echo 'Champions: opted in' :rd_opted_in '| accepted an approved notice version' :rd_notice_accepted '| approved notice versions:' :rd_notice_versions
\echo 'required documents:' :rd_required
\echo 'accounts with a sign-in password now:' :rd_sign_in_open
-- The generated pictures and videos (uploaded by the workflow's media step through the app's own functions, never by
-- this file): present once every account has a picture, a video post and a recorded video reaction exist.
select case when :rd_avatars::integer >= 15 and :rd_videos::integer >= 1 and :rd_clip_reactions::integer >= 1 then 'present'
            when :rd_avatars::integer = 0 and :rd_videos::integer = 0 and :rd_clip_reactions::integer = 0 then 'absent' else 'partial' end as rd_media \gset
\echo 'SP005 REVIEW MEDIA:' :rd_media
\echo 'pictures' :rd_avatars '| live video posts' :rd_videos '| live recorded video reactions' :rd_clip_reactions
select string_agg(f.feature || '=' || f.enabled, ' ' order by f.feature) as rd_switches
from ops.feature_switches f
where f.feature in ('reaction_identity', 'profile_reactions', 'activity_feed', 'split_journey', 'guide_v2', 'champions_periods', 'live_points',
                    'reaction_permanence', 'founder_intelligence', 'sequenced_mentions', 'reading_sessions', 'clique_loyalty', 'reactions',
                    'conversations', 'activity_centre', 'take_sequencing', 'mentions', 'video_posts', 'video_playback', 'community_champions') \gset
\echo 'switches:' :rd_switches
select coalesce(string_agg(r.label || ' ' || c.display || ': ' ||
         coalesce(round(coalesce((select sum(l.points) from sim.loyalty_ledger l where l.member_id = r.user_id), 0), 1)::text, '0') || ' CP', '; ' order by r.label), 'none') as rd_people
from ops.review_accounts r join public.profiles p on p.id = r.user_id
cross join lateral (select p.display_name as display) c \gset
\echo 'balances (loyalty ledger):' :rd_people
