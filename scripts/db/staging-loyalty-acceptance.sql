-- STAGING ONLY. The remaining mandatory loyalty acceptance rows (21 section 4: H5, H7 to H12, J1 to J6, LC1 to
-- LC8, X1 to X4) and the hosted ledger reconciliation, in ONE transaction that is ALWAYS ROLLED BACK.
--   psql "$STAGING_DB_URL" -X -f staging-loyalty-acceptance.sql
-- Ends with one line: LOYALTY ACCEPTANCE: PASS, or the rows that failed. Paste the whole output back to Claude.
--
-- Nothing is kept. Every post, award, Clique join, policy acceptance, switch change and emergency control below exists
-- only inside this transaction and disappears at its end; no other session ever sees any of it (they read committed
-- data only), so members and the controls in force are never affected, not even for a moment.
--
-- Accounts: this script creates NO account and never touches the member launch gate. It uses the 15 supporting
-- accounts of the staging review fixture (scripts/db/staging-review-fixture.sql, seeded by its workflow): review
-- fixture creators 1 to 10 and referrals 1 to 5. They are 'tester' members granted by that approved fixture, marked
-- as test data, on the reserved .invalid domain, banned in Auth (they can never sign in). The fixture supporter (the
-- one account that can sign in) is never used. Before the rows, each account accepts the member documents currently
-- required through the member's own function (app_accept_current_policies), as the app asks any member to; that too
-- is rolled back. Each group of rows runs in its own undone block, starting from the fixture's own state, so the
-- same accounts serve every group and one group never sees another's data.
--
--  * Every member action is the real member function, called as that account (its JWT, the authenticated role):
--    app_follow, app_clique_add, app_create_post, app_like, app_save, app_add_comment, app_repost,
--    app_loyalty_award, app_points_balance, app_loyalty_summary, app_points_activity. Founder rows call the
--    founder functions as the staging founder; controls use the founder's ops functions with actor 'founder'.
--  * A qualified reading is recorded as the reading session records it (a sim.reading_qualifications row; its
--    trigger runs the real award). The reading session itself is proven on the hosted app: the founder's own test
--    after PR #203, and e2e/loyalty-reading-journey.e2e.cjs in CI. Rows that need weeks (the weekly boost, its
--    budget) use backdated posts, Clique joins and readings, as the journey does (21: "backdated fixture rows").
--  * Integrity signals for the hold rows are written as the scan writes them (sim.integrity_flags).
-- Nothing is approved by this run: EB2 stays unapproved; no value, rule or wording changes.
\set ON_ERROR_STOP on
\pset footer off
\pset null '-'

begin isolation level repeatable read;
set local lock_timeout = '10s';
set local statement_timeout = '600s';

-- 0. Where we are. Refuses on member Production, or unless staging is activated as staging-loyalty-activate.sql left it.
do $$
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); staging only';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270116000000') then
    raise exception 'refused: 20270116000000 (the legacy handover) is not recorded here';
  end if;
  if not (ops.feature_on('reading_sessions') and ops.feature_on('clique_loyalty')) then
    raise exception 'refused: reading_sessions and clique_loyalty are not both on (run staging-loyalty-activate.sql first)';
  end if;
  if (select config_version from sim.loyalty_settings where id) <> 'loyalty-eb2' then
    raise exception 'refused: loyalty-eb2 is not in force';
  end if;
  if (select founder_user_id from ops.member_launch_settings where id) is null then
    raise exception 'refused: no launch founder recorded here';
  end if;
  if not pg_catalog.has_function_privilege('ops.set_loyalty_emergency(text, text, boolean, boolean, integer, integer)', 'execute') then
    raise exception 'refused: the connection is not the database owner (use the same connection as the activation)';
  end if;
end $$;

-- The staging review fixture's 15 supporting accounts: present, its testers, and untouched by loyalty.
create temporary table la_pool (i integer primary key, id uuid not null unique) on commit drop;
insert into la_pool (i, id)
select case when f.m[1] = 'referral' then f.m[2]::int else 5 + f.m[2]::int end, f.id
from (select u.id, pg_catalog.regexp_match(lower(u.email), '^review-fixture-(creator|referral)-([0-9]+)@staging-fixture\.invalid$') as m
      from auth.users u
      join ops.member_access a on a.user_id = u.id and a.status = 'active' and a.cohort = 'tester' and a.updated_by = 'staging-review-fixture'
      where u.raw_user_meta_data ->> 'staging_review_fixture' = 'true') f
where f.m is not null and ((f.m[1] = 'referral' and f.m[2]::int between 1 and 5) or (f.m[1] = 'creator' and f.m[2]::int between 1 and 10));
do $$
begin
  if (select count(*) from la_pool) <> 15 then
    raise exception 'refused, nothing changed: the staging review fixture''s 15 supporting accounts are not all here (found %). Seed it first: GitHub Actions, "Staging review fixture", mode seed', (select count(*) from la_pool);
  end if;
  if exists (select 1 from la_pool p where p.id = (select founder_user_id from ops.member_launch_settings where id)) then
    raise exception 'refused: a fixture account is the launch founder';
  end if;
  if exists (select 1 from la_pool p where exists (select 1 from sim.loyalty_awards x where x.member_id = p.id)
                                     or exists (select 1 from sim.loyalty_ledger x where x.member_id = p.id)
                                     or exists (select 1 from sim.reading_qualifications x where x.member_id = p.id)
                                     or exists (select 1 from sim.integrity_flags x where x.member_id = p.id or x.other_id = p.id)) then
    raise exception 'refused, nothing changed: a fixture account already has loyalty or integrity records, so the rows could not start clean';
  end if;
end $$;

\echo ''
\echo '=== 1. Hosted ledger reconciliation (before anything else; staging data as it is) ==='
select (r ->> 'ok') as ok, r ->> 'members' as members, r ->> 'displayed_total' as displayed_total,
       r ->> 'legacy_total' as legacy_total, r ->> 'loyalty_total' as loyalty_total,
       pg_catalog.jsonb_array_length(r -> 'failures') as failures
from (select sim.loyalty_reconcile() as r) x;
\echo '--- loyalty awards on staging since activation, by outcome and reason'
select a.outcome, coalesce(a.reason, '-') as reason, count(*) as awards, sum(a.base_points) as base, sum(a.bonus_points) as bonus,
       count(distinct a.member_id) as members
from sim.loyalty_awards a group by 1, 2 order by 1, 2;
\echo '--- loyalty ledger on staging, by component and status'
select l.component, l.status, count(*) as entries, sum(l.points) as points from sim.loyalty_ledger l group by 1, 2 order by 1, 2;
\echo '--- legacy since the handover (check 082 in the data): both counts must be 0'
select (select count(*) from sim.points_ledger l where l.created_at >= h.retired_at and l.reverses is null
          and l.source_key not like 'restored:%'
          and l.action <> all (array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral'])) as legacy_content_awards_since,
       (select count(*) from sim.unrewarded u where u.created_at >= h.retired_at
          and u.action <> all (array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral'])) as legacy_refusals_since,
       h.retired_at
from sim.legacy_handover h where h.id;

-- 2. Helpers (temporary, this session only).
create temporary table la_result (n serial, row_id text, criterion text, pass boolean, evidence text) on commit drop;

create function pg_temp.la_row(p_row text, p_criterion text, p_pass boolean, p_evidence text) returns void language sql as $$
  insert into la_result (row_id, criterion, pass, evidence) values (p_row, p_criterion, coalesce(p_pass, false), left(p_evidence, 400)) $$;

-- Rows decided inside a block that is undone are kept in memory and written after it.
create function pg_temp.la_mk(p_row text, p_criterion text, p_pass boolean, p_evidence text) returns jsonb language sql immutable as $$
  select pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('r', p_row, 'c', p_criterion, 'p', coalesce(p_pass, false), 'e', p_evidence)) $$;
create function pg_temp.la_flush(p_rows jsonb) returns void language sql as $$
  insert into la_result (row_id, criterion, pass, evidence)
  select x ->> 'r', x ->> 'c', (x ->> 'p')::boolean, left(x ->> 'e', 400) from pg_catalog.jsonb_array_elements(p_rows) with ordinality j(x, o) order by o $$;

-- A member function as one account; returns its answer as jsonb (null for a void function).
create function pg_temp.la_get(p_member uuid, p_sql text) returns jsonb language plpgsql as $$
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

-- A fixture account by its place (1 to 5: referrals 1 to 5; 6 to 15: creators 1 to 10).
create function pg_temp.la_p(p_i integer) returns uuid language sql stable as $$ select id from la_pool where i = p_i $$;

-- The acceptance timeline: week w of a 20-week history ending at the current consistency period.
create function pg_temp.la_at(p_w numeric) returns timestamptz language sql stable as $$
  select sim.loyalty_period_start(c.period_anchor, c.consistency_period_days, pg_catalog.now()) - interval '20 weeks'
         + pg_catalog.make_interval(secs => (p_w * 7 * 86400)::double precision)
  from sim.loyalty_configs c where c.version = 'loyalty-eb2' $$;

-- Backdated Clique join and post (fixture rows, as the journey writes them).
create function pg_temp.la_join(p_fan uuid, p_creator uuid, p_w numeric) returns void language sql as $$
  insert into social.follows (follower_id, creator_id, followed_at) values (p_fan, p_creator, pg_temp.la_at(p_w) - interval '1 hour') on conflict do nothing;
  insert into social.clique_members (fan_id, creator_id, added_at) values (p_fan, p_creator, pg_temp.la_at(p_w)) $$;
create function pg_temp.la_post(p_creator uuid, p_w numeric) returns uuid language sql as $$
  insert into social.posts (author_id, body, created_at)
  values (p_creator, 'Loyalty acceptance post ' || gen_random_uuid(), pg_temp.la_at(p_w)) returning id $$;

create function pg_temp.la_post_body(p_creator uuid, p_w numeric, p_body text) returns uuid language sql as $$
  insert into social.posts (author_id, body, created_at) values (p_creator, p_body, pg_temp.la_at(p_w)) returning id $$;

-- A qualified reading (at week w, or now when null), then the member's own award answer.
create function pg_temp.la_read(p_member uuid, p_post uuid, p_w numeric) returns jsonb language plpgsql as $$
begin
  insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
  select p_member, s.id, s.author_id, 'text', 'reading', gen_random_uuid(), 'reading-v0', 3000, 3000,
         case when p_w is null then pg_catalog.now() else pg_temp.la_at(p_w) end
  from social.posts s where s.id = p_post;
  return pg_temp.la_get(p_member, pg_catalog.format('select public.app_loyalty_award(%L)', p_post)) || pg_catalog.jsonb_build_object('post', p_post);
end $$;

-- n new posts by one creator in week w, each read an hour later.
create function pg_temp.la_burst(p_member uuid, p_creator uuid, p_w numeric, p_n integer) returns jsonb language plpgsql as $$
declare out jsonb := '[]'; t numeric; i integer;
begin
  for i in 1 .. p_n loop
    t := p_w + ((i - 0.5) * (5.0 / 7)) / p_n;
    out := out || pg_temp.la_read(p_member, pg_temp.la_post(p_creator, t), t + 1.0 / 168);
  end loop;
  return out;
end $$;

create function pg_temp.la_sum(p_awards jsonb, p_key text) returns bigint language sql immutable as $$
  select coalesce(sum((a ->> p_key)::numeric), 0)::bigint from pg_catalog.jsonb_array_elements(p_awards) a $$;
create function pg_temp.la_all(p_awards jsonb, p_status text) returns boolean language sql immutable as $$
  select coalesce(bool_and(a ->> 'status' = p_status), false) from pg_catalog.jsonb_array_elements(p_awards) a $$;
create function pg_temp.la_legacy_rows() returns bigint language sql stable as $$
  select count(*) from sim.points_ledger l
  where l.action <> all (array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral']) $$;
create function pg_temp.la_ledger_rows(p_member uuid) returns bigint language sql stable as $$
  select count(*) from sim.loyalty_ledger x where x.member_id = p_member $$;
create function pg_temp.la_flag(p_kind text, p_member uuid, p_other uuid, p_w numeric) returns void language sql as $$
  insert into sim.integrity_flags (kind, member_id, other_id, day, detail, created_at)
  values (p_kind, p_member, p_other, pg_temp.la_at(p_w)::date, '{}', pg_temp.la_at(p_w)) $$;

-- 3. The rows.
do $$
declare
  F uuid := (select founder_user_id from ops.member_launch_settings where id);
  retired timestamptz := (select retired_at from sim.legacy_handover where id);
  legacy0 bigint := pg_temp.la_legacy_rows();
  legacy_sum0 bigint := (select coalesce(sum(points), 0) from sim.points_ledger);
  c uuid; m uuid; n uuid; q uuid; w uuid; cw uuid; b uuid; hv uuid; hvc uuid; ra uuid; rb uuid; su uuid; suc uuid; ea uuid; dm uuid; dc uuid;
  bc uuid[] := '{}'; ec uuid[] := '{}'; pend jsonb := '[]';
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; px uuid;
  a jsonb; a2 jsonb; s jsonb; bal jsonb; act jsonb; rec jsonb; ov jsonb; wk jsonb := '[]'; arr jsonb;
  k integer; x bigint; y bigint; z bigint; ok boolean; txt text; t0 timestamptz;
  g_rows bigint; g_sum bigint; lc7 text := ''; lc8x bigint := 0; lc8y bigint := 0; st jsonb;
begin
  -- The fixture accounts start with no Clique or follow between them (inside this transaction only), and accept the
  -- member documents currently required, through the member's own function, where any are outstanding.
  delete from social.clique_members where fan_id in (select id from la_pool) and creator_id in (select id from la_pool);
  delete from social.follows where follower_id in (select id from la_pool) and creator_id in (select id from la_pool);
  for k in 1 .. 15 loop
    if exists (select 1 from ops.policy_requirements) then
      st := pg_temp.la_get(pg_temp.la_p(k), 'select public.app_my_policy_status()');
      if pg_catalog.jsonb_array_length(st -> 'outstanding') > 0 then
        perform pg_temp.la_get(pg_temp.la_p(k), pg_catalog.format('select public.app_accept_current_policies(%L, %L::jsonb)',
                                                                  'loyalty-acceptance', (st -> 'required')::text));
      end if;
    end if;
  end loop;
  legacy0 := pg_temp.la_legacy_rows();
  legacy_sum0 := (select coalesce(sum(points), 0) from sim.points_ledger);

  -- Group G1 (H5, LC1, LC3, LC4, LC5): its own undone block.
  begin
    c := pg_temp.la_p(6); m := pg_temp.la_p(1); n := pg_temp.la_p(2); q := pg_temp.la_p(3); dm := pg_temp.la_p(4); dc := pg_temp.la_p(7);
    g_rows := pg_temp.la_legacy_rows(); g_sum := (select coalesce(sum(points), 0) from sim.points_ledger);
    perform pg_temp.la_get(m, pg_catalog.format('select public.app_follow(%L, null)', c));
    perform pg_temp.la_get(m, pg_catalog.format('select public.app_clique_add(%L)', c));
    perform pg_temp.la_get(n, pg_catalog.format('select public.app_follow(%L, null)', c));

    -- H5: one award per post; asking again answers the same award and adds nothing.
    p1 := (pg_temp.la_get(c, $q$select public.app_create_post('A Clique post for the acceptance, the first one')$q$) #>> '{}')::uuid;
    a := pg_temp.la_read(m, p1, null);
    x := pg_temp.la_ledger_rows(m);
    a2 := pg_temp.la_get(m, pg_catalog.format('select public.app_loyalty_award(%L)', p1));
    pend := pend || pg_temp.la_mk('H5', 'the same post again: the same award, nothing added',
      a ->> 'status' = 'issued' and (a ->> 'base')::int = 4 and a2 ->> 'award' = a ->> 'award' and (a2 ->> 'replayed')::boolean
        and pg_temp.la_ledger_rows(m) = x,
      pg_catalog.format('first %s base %s award %s; again award %s replayed %s; ledger rows %s then %s',
        a ->> 'status', a ->> 'base', a ->> 'award', a2 ->> 'award', a2 ->> 'replayed', x, pg_temp.la_ledger_rows(m)));

    -- LC1: only Clique consumption earns.
    a := pg_temp.la_read(n, p1, null);
    p2 := (pg_temp.la_get(c, $q$select public.app_create_post('A Clique post for the acceptance, the second one')$q$) #>> '{}')::uuid;
    x := pg_temp.la_legacy_rows(); y := pg_temp.la_ledger_rows(m);
    perform pg_temp.la_get(m, pg_catalog.format('select public.app_like(%L)', p2));
    perform pg_temp.la_get(m, pg_catalog.format('select public.app_save(%L)', p2));
    perform pg_temp.la_get(m, pg_catalog.format('select public.app_add_comment(%L, %L)', p2, 'A considered comment for the loyalty acceptance run'));
    z := pg_temp.la_ledger_rows(m) - y; y := pg_temp.la_legacy_rows() - x;
    ok := y = 0 and z = 0;
    a2 := pg_temp.la_read(m, p2, null);
    pend := pend || pg_temp.la_mk('LC1', 'only Clique consumption earns',
      a ->> 'status' <> 'issued' and coalesce(a ->> 'reason', '') = 'not_in_clique' and ok
        and a2 ->> 'status' = 'issued' and (a2 ->> 'base')::int = 4
        and (select count(*) from sim.loyalty_ledger l where l.member_id = m and l.post_id = p2 and l.component = 'base' and l.reverses is null) = 1
        and (select count(*) from sim.points_ledger l where l.member_id = m and l.post_id = p2) = 0,
      pg_catalog.format('outside the Clique: %s/%s; like, save, comment added legacy %s, loyalty %s; then the read: %s base %s',
        a ->> 'status', a ->> 'reason', y, z, a2 ->> 'status', a2 ->> 'base'));

    -- LC3: every eligible new post is an earning opportunity.
    p3 := (pg_temp.la_get(c, $q$select public.app_create_post('Acceptance: a third Clique post with its own words')$q$) #>> '{}')::uuid;
    p4 := (pg_temp.la_get(c, $q$select public.app_create_post('Acceptance: a fourth Clique post with other words')$q$) #>> '{}')::uuid;
    a := pg_temp.la_read(m, p3, null); a2 := pg_temp.la_read(m, p4, null);
    pend := pend || pg_temp.la_mk('LC3', 'every eligible new canonical post earns once',
      a ->> 'status' = 'issued' and a2 ->> 'status' = 'issued' and (a ->> 'base')::int = 4 and (a2 ->> 'base')::int = 4,
      pg_catalog.format('two new posts: %s base %s, %s base %s', a ->> 'status', a ->> 'base', a2 ->> 'status', a2 ->> 'base'));

    -- LC4: no duplicate base points. A repost (by another member: a creator cannot repost their own post) is the same
    -- post, answered with its award; the same text published again an hour later is a duplicate of the original.
    y := pg_temp.la_ledger_rows(m);
    begin
      perform pg_temp.la_get(n, pg_catalog.format('select public.app_repost(%L)', p3));
      txt := 'reposted by another member';
    exception when others then
      txt := 'repost refused (' || sqlerrm || ')';
    end;
    a := pg_temp.la_get(m, pg_catalog.format('select public.app_loyalty_award(%L)', p3));
    perform pg_temp.la_join(dm, dc, -0.1);
    p5 := pg_temp.la_post_body(dc, 5.0, 'Acceptance: the same words, published twice by one creator');
    s := pg_temp.la_read(dm, p5, 5.01);
    px := pg_temp.la_post_body(dc, 5.0 + 1.0 / 168, 'Acceptance: the same words, published twice by one creator');
    z := pg_temp.la_ledger_rows(dm);
    a2 := pg_temp.la_read(dm, px, 5.0 + 2.0 / 168);
    pend := pend || pg_temp.la_mk('LC4', 'no duplicate base points',
      txt = 'reposted by another member' and (a ->> 'replayed')::boolean and pg_temp.la_ledger_rows(m) = y
        and s ->> 'status' = 'issued' and coalesce(a2 ->> 'reason', '') = 'already_counted' and a2 ->> 'canonical_post' = p5::text
        and pg_temp.la_ledger_rows(dm) = z,
      pg_catalog.format('%s: its award answered again (replayed %s), ledger rows added %s; the same text an hour later: first %s, then %s with the original as canonical %s, ledger rows added %s',
        txt, a ->> 'replayed', pg_temp.la_ledger_rows(m) - y, s ->> 'status', coalesce(a2 ->> 'reason', a2 ->> 'status'),
        a2 ->> 'canonical_post' = p5::text, pg_temp.la_ledger_rows(dm) - z));

    -- LC5: quiet consumers qualify (joins and only reads; no like, save or comment).
    perform pg_temp.la_get(q, pg_catalog.format('select public.app_follow(%L, null)', c));
    perform pg_temp.la_get(q, pg_catalog.format('select public.app_clique_add(%L)', c));
    a := pg_temp.la_read(q, p4, null);
    pend := pend || pg_temp.la_mk('LC5', 'a quiet member earns from reading alone',
      a ->> 'status' = 'issued' and (a ->> 'base')::int = 4,
      pg_catalog.format('reading only: %s base %s', a ->> 'status', a ->> 'base'));

    perform 1;
    -- LC7 and LC8 for this group, before it is undone.
    if pg_temp.la_legacy_rows() <> g_rows or (select coalesce(sum(points), 0) from sim.points_ledger) <> g_sum then
      lc7 := lc7 || 'G1 (H5, LC1, LC3, LC4, LC5): legacy rows ' || g_rows || ' then ' || pg_temp.la_legacy_rows() || '; ';
    end if;
    lc8x := lc8x + (select count(*) from sim.points_ledger l
                    where l.created_at >= retired and l.reverses is null and l.source_key not like 'restored:%'
                      and l.action <> all (array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral']));
    lc8y := lc8y + (select count(*) from sim.points_ledger l join social.posts s on s.id = l.post_id
                      join sim.loyalty_awards a on a.member_id = l.member_id and (a.post_id = l.post_id or a.canonical_post_id = l.post_id)
                    where l.reverses is null and s.created_at >= retired);
    raise exception 'la_undo';
  exception when others then
    if sqlerrm <> 'la_undo' then pend := pend || pg_temp.la_mk('G1 (H5, LC1, LC3, LC4, LC5)', 'group G1 (H5, LC1, LC3, LC4, LC5) ran to the end', false, 'error: ' || sqlerrm); end if;
  end;

  -- Group G2 (H7, LC6, H8, J2 to J6, X2 to X4, H9, H10): its own undone block.
  begin
    w := pg_temp.la_p(1); cw := pg_temp.la_p(6);
    g_rows := pg_temp.la_legacy_rows(); g_sum := (select coalesce(sum(points), 0) from sim.points_ledger);
    -- H7 and LC6: the weekly boost, its own entry; base unchanged by it.
    perform pg_temp.la_join(w, cw, -0.1);
    for k in 0 .. 2 loop
      wk := wk || pg_catalog.jsonb_build_array(pg_temp.la_burst(w, cw, k, 2));
    end loop;
    act := pg_temp.la_get(w, 'select public.app_points_activity(null, 200)');
    select e into a from pg_catalog.jsonb_array_elements(act) e where e ->> 'explanation_key' = 'weekly_points_boost' and e ->> 'post' = wk #>> '{1,0,post}' limit 1;
    select e into a2 from pg_catalog.jsonb_array_elements(act) e where e ->> 'component' = 'base' and e ->> 'post' = wk #>> '{1,0,post}' limit 1;
    pend := pend || pg_temp.la_mk('H7', 'the weekly boost is its own activity entry',
      pg_temp.la_sum(wk -> 0, 'bonus') = 0 and pg_temp.la_sum(wk -> 1, 'bonus') = 4 and pg_temp.la_sum(wk -> 2, 'bonus') = 4
        and (a ->> 'points')::int = 4 and (a2 ->> 'points')::int = 4 and a ->> 'id' <> a2 ->> 'id',
      pg_catalog.format('bonus by week %s, %s, %s; boost entry %s points, base entry %s points',
        pg_temp.la_sum(wk -> 0, 'bonus'), pg_temp.la_sum(wk -> 1, 'bonus'), pg_temp.la_sum(wk -> 2, 'bonus'), a ->> 'points', a2 ->> 'points'));
    select count(*) filter (where l.component = 'bonus'), count(*) filter (where l.component = 'base' and l.points <> 4)
    into x, y from sim.loyalty_ledger l where l.member_id = w and l.reverses is null;
    pend := pend || pg_temp.la_mk('LC6', 'bonuses are separate ledger entries; base entries unchanged',
      x = 2 and y = 0, pg_catalog.format('bonus entries %s; base entries not 4: %s', x, y));

    -- H8: one balance.
    bal := pg_temp.la_get(w, 'select public.app_points_balance()');
    s := pg_temp.la_get(w, 'select public.app_loyalty_summary()');
    act := pg_temp.la_get(w, 'select public.app_points_activity(null, 200)');
    select coalesce(sum((e ->> 'points')::bigint) filter (where (e ->> 'counts_in_balance')::boolean), 0) into x from pg_catalog.jsonb_array_elements(act) e;
    pend := pend || pg_temp.la_mk('H8', 'one balance: legacy plus loyalty, simulated, not redeemable; activity adds up',
      (bal ->> 'balance')::bigint = (bal #>> '{sources,0,confirmed}')::bigint + (s #>> '{points,available}')::bigint
        and x = (bal ->> 'balance')::bigint and not (bal ->> 'redeemable')::boolean and (bal ->> 'simulated')::boolean,
      pg_catalog.format('balance %s = legacy %s + loyalty %s; activity %s; redeemable %s', bal ->> 'balance', bal #>> '{sources,0,confirmed}',
        s #>> '{points,available}', x, bal ->> 'redeemable'));

    -- J2, J3, X2, X3 (paused): an earning pause. Undone at the end of this block.
    begin
      bal := pg_temp.la_get(w, 'select public.app_points_balance()');
      perform ops.set_loyalty_emergency('founder', 'Acceptance: pause test (rolled back)', true, false, null, null);
      pend := pend || pg_temp.la_mk('J2', 'the earning pause is recorded',
        (select earning_paused from sim.loyalty_emergency where id), 'earning_paused ' || (select earning_paused from sim.loyalty_emergency where id));
      s := pg_temp.la_get(w, 'select public.app_loyalty_summary()');
      a := pg_temp.la_read(w, pg_temp.la_post(cw, 2.5), 2.51);
      a2 := pg_temp.la_get(w, 'select public.app_points_balance()');
      pend := pend || pg_temp.la_mk('J3', 'paused: nothing earned, nothing pending, confirmed unchanged',
        s ->> 'earning_status' = 'earning_paused' and a ->> 'status' = 'not_awarded' and a ->> 'explanation_key' = 'earning_paused'
          and coalesce((a ->> 'pending_points')::int, 0) = 0 and a2 ->> 'balance' = bal ->> 'balance' and (a2 ->> 'pending')::int = 0,
        pg_catalog.format('member sees %s; the read: %s/%s, pending %s; balance %s then %s', s ->> 'earning_status', a ->> 'status',
          a ->> 'explanation_key', a ->> 'pending_points', bal ->> 'balance', a2 ->> 'balance'));
      x := pg_temp.la_legacy_rows(); y := pg_temp.la_ledger_rows(w);
      px := wk #>> '{2,0,post}';
      perform pg_temp.la_get(w, pg_catalog.format('select public.app_like(%L)', px));
      perform pg_temp.la_get(w, pg_catalog.format('select public.app_add_comment(%L, %L)', px, 'A considered comment while earning is paused'));
      pend := pend || pg_temp.la_mk('X2', 'paused: likes and comments earn nothing from either engine; the handover stands',
        pg_temp.la_legacy_rows() = x and pg_temp.la_ledger_rows(w) = y and (select retired_at from sim.legacy_handover where id) = retired,
        pg_catalog.format('legacy rows added %s, loyalty rows added %s, retired_at unchanged %s', pg_temp.la_legacy_rows() - x,
          pg_temp.la_ledger_rows(w) - y, (select retired_at from sim.legacy_handover where id) = retired));
      pend := pend || pg_temp.la_mk('X3 paused', 'paused: referral not stopped, likes stopped',
        not sim.legacy_content_stopped('qualified_referral') and sim.legacy_content_stopped('like'),
        pg_catalog.format('qualified_referral stopped %s, like stopped %s', sim.legacy_content_stopped('qualified_referral'), sim.legacy_content_stopped('like')));
      raise exception 'la_undo';
    exception when others then
      if sqlerrm <> 'la_undo' then pend := pend || pg_temp.la_mk('J2-J3', 'pause block', false, 'error: ' || sqlerrm); end if;
    end;

    -- J4: bonus pause only: base earned, no bonus (control: the same read without the pause pays the bonus).
    px := pg_temp.la_post(cw, 3.2);
    begin
      a := pg_temp.la_read(w, px, 3.21);
      raise exception 'la_undo';
    exception when others then
      if sqlerrm <> 'la_undo' then a := pg_catalog.jsonb_build_object('error', sqlerrm); end if;
    end;
    begin
      perform ops.set_loyalty_emergency('founder', 'Acceptance: bonus pause test (rolled back)', false, true, null, null);
      a2 := pg_temp.la_read(w, px, 3.21);
      raise exception 'la_undo';
    exception when others then
      if sqlerrm <> 'la_undo' then a2 := pg_catalog.jsonb_build_object('error', sqlerrm); end if;
    end;
    pend := pend || pg_temp.la_mk('J4', 'bonus pause: base earned, no bonus',
      a ->> 'status' = 'issued' and (a ->> 'bonus')::int > 0 and a2 ->> 'status' = 'issued' and (a2 ->> 'base')::int = 4 and (a2 ->> 'bonus')::int = 0,
      pg_catalog.format('without the pause: base %s bonus %s; with it: base %s bonus %s', a ->> 'base', a ->> 'bonus', a2 ->> 'base', a2 ->> 'bonus'));

    -- X4 and X3 (off): switch clique_loyalty off; legacy still issues nothing; back on, the same handover record.
    begin
      update ops.feature_switches set enabled = false, updated_at = pg_catalog.now(), updated_by = 'loyalty-acceptance' where feature = 'clique_loyalty';
      x := pg_temp.la_legacy_rows();
      px := wk #>> '{2,1,post}';
      perform pg_temp.la_get(w, pg_catalog.format('select public.app_like(%L)', px));
      perform pg_temp.la_get(w, pg_catalog.format('select public.app_add_comment(%L, %L)', px, 'A considered comment with the switch off'));
      p5 := (pg_temp.la_get(cw, $q$select public.app_create_post('Acceptance: a post published while the switch is off')$q$) #>> '{}')::uuid;
      a := pg_temp.la_get(w, pg_catalog.format('select public.app_latest_award(%L, %L)', px, 'like'));
      s := pg_temp.la_get(w, 'select public.app_features()');
      pend := pend || pg_temp.la_mk('X4', 'switch off: legacy issues nothing; the handover stands; features say retired',
        not ops.feature_on('clique_loyalty') and pg_temp.la_legacy_rows() = x
          and (a is null or a = 'null'::jsonb or coalesce((a ->> 'awarded')::boolean, false) = false)
          and (select retired_at from sim.legacy_handover where id) = retired and (s ->> 'legacy_content_retired')::boolean,
        pg_catalog.format('legacy rows added %s; latest award for the like %s; retired_at unchanged %s; app_features legacy_content_retired %s',
          pg_temp.la_legacy_rows() - x, coalesce(a::text, 'none'), (select retired_at from sim.legacy_handover where id) = retired,
          s ->> 'legacy_content_retired'));
      pend := pend || pg_temp.la_mk('X3 off', 'switch off: referral not stopped, likes stopped',
        not sim.legacy_content_stopped('qualified_referral') and sim.legacy_content_stopped('like'),
        pg_catalog.format('qualified_referral stopped %s, like stopped %s', sim.legacy_content_stopped('qualified_referral'), sim.legacy_content_stopped('like')));
      raise exception 'la_undo';
    exception when others then
      if sqlerrm <> 'la_undo' then pend := pend || pg_temp.la_mk('X4', 'switch-off block', false, 'error: ' || sqlerrm); end if;
    end;
    pend := pend || pg_temp.la_mk('X4 back on', 'back on: the same handover record stands',
      ops.feature_on('clique_loyalty') and (select retired_at from sim.legacy_handover where id) = retired,
      pg_catalog.format('clique_loyalty on %s; retired_at %s', ops.feature_on('clique_loyalty'), (select retired_at from sim.legacy_handover where id)));

    -- J6: controls off (recorded, then rolled back with everything); reconciliation still adds up.
    perform ops.set_loyalty_emergency('founder', 'Acceptance: controls off (rolled back)', false, false, null, null);
    rec := sim.loyalty_reconcile();
    pend := pend || pg_temp.la_mk('J6', 'controls off; the reconciliation adds up',
      not (select earning_paused or bonus_paused from sim.loyalty_emergency where id) and (rec ->> 'ok')::boolean,
      pg_catalog.format('reconcile ok %s, members %s, failures %s', rec ->> 'ok', rec ->> 'members', rec -> 'failures'));

    -- H9: the founder's reconciliation, as the founder.
    rec := pg_temp.la_get(F, 'select public.app_founder_loyalty_reconciliation()');
    pend := pend || pg_temp.la_mk('H9', 'displayed total = legacy + loyalty, no double count',
      (rec ->> 'ok')::boolean and (rec ->> 'displayed_total')::bigint = (rec ->> 'legacy_total')::bigint + (rec ->> 'loyalty_total')::bigint,
      pg_catalog.format('ok %s: displayed %s = legacy %s + loyalty %s', rec ->> 'ok', rec ->> 'displayed_total', rec ->> 'legacy_total', rec ->> 'loyalty_total'));

    -- H10: the founder's overview matches the ledger.
    t0 := pg_temp.la_at(-1);
    ov := pg_temp.la_get(F, pg_catalog.format('select public.app_founder_loyalty_overview(%L, %L)', t0, pg_catalog.now() + interval '1 day'));
    select coalesce(sum(l.points) filter (where l.component = 'base'), 0), coalesce(sum(l.points) filter (where l.component = 'bonus'), 0)
    into x, y from sim.loyalty_ledger l where l.reverses is null and l.created_at >= t0 and l.created_at < pg_catalog.now() + interval '1 day';
    pend := pend || pg_temp.la_mk('H10', 'the founder overview matches the ledger',
      (ov #>> '{issued,base}')::bigint = x and (ov #>> '{issued,bonus}')::bigint = y and (ov ->> 'switch_on')::boolean,
      pg_catalog.format('overview base %s bonus %s; ledger base %s bonus %s; awards %s', ov #>> '{issued,base}', ov #>> '{issued,bonus}', x, y, ov -> 'awards'));

    perform 1;
    -- LC7 and LC8 for this group, before it is undone.
    if pg_temp.la_legacy_rows() <> g_rows or (select coalesce(sum(points), 0) from sim.points_ledger) <> g_sum then
      lc7 := lc7 || 'G2 (H7, LC6, H8, J2 to J6, X2 to X4, H9, H10): legacy rows ' || g_rows || ' then ' || pg_temp.la_legacy_rows() || '; ';
    end if;
    lc8x := lc8x + (select count(*) from sim.points_ledger l
                    where l.created_at >= retired and l.reverses is null and l.source_key not like 'restored:%'
                      and l.action <> all (array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral']));
    lc8y := lc8y + (select count(*) from sim.points_ledger l join social.posts s on s.id = l.post_id
                      join sim.loyalty_awards a on a.member_id = l.member_id and (a.post_id = l.post_id or a.canonical_post_id = l.post_id)
                    where l.reverses is null and s.created_at >= retired);
    raise exception 'la_undo';
  exception when others then
    if sqlerrm <> 'la_undo' then pend := pend || pg_temp.la_mk('G2 (H7, LC6, H8, J2 to J6, X2 to X4, H9, H10)', 'group G2 (H7, LC6, H8, J2 to J6, X2 to X4, H9, H10) ran to the end', false, 'error: ' || sqlerrm); end if;
  end;

  -- Group G3 (H7b): its own undone block.
  begin
    b := pg_temp.la_p(1);
    for k in 1 .. 10 loop bc := bc || pg_temp.la_p(5 + k); end loop;
    bc := bc || pg_temp.la_p(2);
    g_rows := pg_temp.la_legacy_rows(); g_sum := (select coalesce(sum(points), 0) from sim.points_ledger);
    -- H7 (budget): 100 a week across 11 creators runs out; base continues.
    for k in 1 .. 11 loop
      perform pg_temp.la_join(b, bc[k], -0.1);
    end loop;
    for k in 0 .. 3 loop
      for x in 1 .. 11 loop
        perform pg_temp.la_burst(b, bc[x], k, 1);
      end loop;
    end loop;
    arr := '[]';
    for x in 1 .. 11 loop
      arr := arr || pg_temp.la_burst(b, bc[x], 4, 1);
    end loop;
    pend := pend || pg_temp.la_mk('H7b', 'the bonus budget runs out; base points continue',
      pg_temp.la_sum(arr, 'bonus') = 100 and pg_temp.la_sum(arr, 'base') = 44 and arr #>> '{10,explanation_key}' = 'bonus_used_up_still_earning_base',
      pg_catalog.format('week 4 across 11 creators: bonus %s, base %s; the last says %s', pg_temp.la_sum(arr, 'bonus'), pg_temp.la_sum(arr, 'base'), arr #>> '{10,explanation_key}'));

    perform 1;
    -- LC7 and LC8 for this group, before it is undone.
    if pg_temp.la_legacy_rows() <> g_rows or (select coalesce(sum(points), 0) from sim.points_ledger) <> g_sum then
      lc7 := lc7 || 'G3 (H7b): legacy rows ' || g_rows || ' then ' || pg_temp.la_legacy_rows() || '; ';
    end if;
    lc8x := lc8x + (select count(*) from sim.points_ledger l
                    where l.created_at >= retired and l.reverses is null and l.source_key not like 'restored:%'
                      and l.action <> all (array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral']));
    lc8y := lc8y + (select count(*) from sim.points_ledger l join social.posts s on s.id = l.post_id
                      join sim.loyalty_awards a on a.member_id = l.member_id and (a.post_id = l.post_id or a.canonical_post_id = l.post_id)
                    where l.reverses is null and s.created_at >= retired);
    raise exception 'la_undo';
  exception when others then
    if sqlerrm <> 'la_undo' then pend := pend || pg_temp.la_mk('G3 (H7b)', 'group G3 (H7b) ran to the end', false, 'error: ' || sqlerrm); end if;
  end;

  -- Group G4 (LC2): its own undone block.
  begin
    hv := pg_temp.la_p(1); hvc := pg_temp.la_p(6);
    g_rows := pg_temp.la_legacy_rows(); g_sum := (select coalesce(sum(points), 0) from sim.points_ledger);
    -- LC2: no daily or weekly base limits (40 posts in one week, a velocity flag: every one earns, no hold).
    perform pg_temp.la_join(hv, hvc, -0.1);
    perform pg_temp.la_flag('consumption_velocity', hv, null, 10);
    arr := pg_temp.la_burst(hv, hvc, 10, 40);
    pend := pend || pg_temp.la_mk('LC2', 'no daily or weekly base limits',
      pg_temp.la_all(arr, 'issued') and pg_temp.la_sum(arr, 'base') = 160
        and not exists (select 1 from sim.loyalty_awards x where x.member_id = hv and x.outcome = 'not_awarded'),
      pg_catalog.format('40 reads in a week: all issued %s, base %s, classes %s', pg_temp.la_all(arr, 'issued'), pg_temp.la_sum(arr, 'base'),
        (select string_agg(distinct x.integrity_class, ',') from sim.loyalty_awards x where x.member_id = hv)));

    perform 1;
    -- LC7 and LC8 for this group, before it is undone.
    if pg_temp.la_legacy_rows() <> g_rows or (select coalesce(sum(points), 0) from sim.points_ledger) <> g_sum then
      lc7 := lc7 || 'G4 (LC2): legacy rows ' || g_rows || ' then ' || pg_temp.la_legacy_rows() || '; ';
    end if;
    lc8x := lc8x + (select count(*) from sim.points_ledger l
                    where l.created_at >= retired and l.reverses is null and l.source_key not like 'restored:%'
                      and l.action <> all (array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral']));
    lc8y := lc8y + (select count(*) from sim.points_ledger l join social.posts s on s.id = l.post_id
                      join sim.loyalty_awards a on a.member_id = l.member_id and (a.post_id = l.post_id or a.canonical_post_id = l.post_id)
                    where l.reverses is null and s.created_at >= retired);
    raise exception 'la_undo';
  exception when others then
    if sqlerrm <> 'la_undo' then pend := pend || pg_temp.la_mk('G4 (LC2)', 'group G4 (LC2) ran to the end', false, 'error: ' || sqlerrm); end if;
  end;

  -- Group G5 (H11): its own undone block.
  begin
    ra := pg_temp.la_p(1); rb := pg_temp.la_p(6);
    g_rows := pg_temp.la_legacy_rows(); g_sum := (select coalesce(sum(points), 0) from sim.points_ledger);
    -- H11: a legitimate reciprocal pair earns, no hold.
    perform pg_temp.la_join(ra, rb, -0.1); perform pg_temp.la_join(rb, ra, -0.1);
    perform pg_temp.la_flag('reciprocal_engagement', ra, rb, 10); perform pg_temp.la_flag('pair_concentration', ra, rb, 10);
    perform pg_temp.la_flag('reciprocal_engagement', rb, ra, 10); perform pg_temp.la_flag('pair_concentration', rb, ra, 10);
    arr := '[]';
    for k in 1 .. 3 loop
      arr := arr || pg_temp.la_read(ra, pg_temp.la_post(rb, 10 + k * 0.1), 10 + k * 0.1 + 0.01);
      arr := arr || pg_temp.la_read(rb, pg_temp.la_post(ra, 10 + k * 0.1 + 0.02), 10 + k * 0.1 + 0.03);
    end loop;
    pend := pend || pg_temp.la_mk('H11', 'a reciprocal Clique pair earns, no hold',
      pg_temp.la_all(arr, 'issued') and pg_temp.la_sum(arr, 'base') = 24
        and (select string_agg(distinct x.integrity_class, ',') from sim.loyalty_awards x where x.member_id in (ra, rb)) = 'legitimate_reciprocal',
      pg_catalog.format('6 reads: all issued %s, base %s, class %s', pg_temp.la_all(arr, 'issued'), pg_temp.la_sum(arr, 'base'),
        (select string_agg(distinct x.integrity_class, ',') from sim.loyalty_awards x where x.member_id in (ra, rb))));

    perform 1;
    -- LC7 and LC8 for this group, before it is undone.
    if pg_temp.la_legacy_rows() <> g_rows or (select coalesce(sum(points), 0) from sim.points_ledger) <> g_sum then
      lc7 := lc7 || 'G5 (H11): legacy rows ' || g_rows || ' then ' || pg_temp.la_legacy_rows() || '; ';
    end if;
    lc8x := lc8x + (select count(*) from sim.points_ledger l
                    where l.created_at >= retired and l.reverses is null and l.source_key not like 'restored:%'
                      and l.action <> all (array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral']));
    lc8y := lc8y + (select count(*) from sim.points_ledger l join social.posts s on s.id = l.post_id
                      join sim.loyalty_awards a on a.member_id = l.member_id and (a.post_id = l.post_id or a.canonical_post_id = l.post_id)
                    where l.reverses is null and s.created_at >= retired);
    raise exception 'la_undo';
  exception when others then
    if sqlerrm <> 'la_undo' then pend := pend || pg_temp.la_mk('G5 (H11)', 'group G5 (H11) ran to the end', false, 'error: ' || sqlerrm); end if;
  end;

  -- Group G6 (H12, J1): its own undone block.
  begin
    su := pg_temp.la_p(1); suc := pg_temp.la_p(6);
    g_rows := pg_temp.la_legacy_rows(); g_sum := (select coalesce(sum(points), 0) from sim.points_ledger);
    -- H12 and J1: corroborated signals hold; the founder releases one and declines another.
    perform pg_temp.la_join(su, suc, -0.1);
    perform pg_temp.la_flag('reciprocal_engagement', su, suc, 0.9);
    perform pg_temp.la_flag('pair_concentration', su, suc, 0.9);
    perform pg_temp.la_flag('referral_lockstep', su, suc, 1.05);
    arr := pg_temp.la_burst(su, suc, 1, 3);
    pend := pend || pg_temp.la_mk('H12', 'corroborated signals hold the award: pending, not earned',
      pg_temp.la_all(arr, 'pending_review') and pg_temp.la_sum(arr, 'pending_points') = 12 and pg_temp.la_sum(arr, 'total') = 0,
      pg_catalog.format('3 reads: all pending %s, pending points %s, earned %s', pg_temp.la_all(arr, 'pending_review'),
        pg_temp.la_sum(arr, 'pending_points'), pg_temp.la_sum(arr, 'total')));
    a := pg_temp.la_get(F, pg_catalog.format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', arr #>> '{0,award}', 'release', 'Acceptance: reviewed, genuine'));
    a2 := pg_temp.la_get(F, pg_catalog.format('select public.app_founder_loyalty_resolve_hold(%s, %L, %L)', arr #>> '{1,award}', 'decline', 'Acceptance: confirmed collusion'));
    s := pg_temp.la_get(su, pg_catalog.format('select public.app_loyalty_award(%L)', arr #>> '{1,post}'));
    pend := pend || pg_temp.la_mk('J1', 'release and decline, each with its reason',
      a ->> 'status' = 'issued' and a #>> '{review,status}' = 'released' and a2 ->> 'status' = 'rejected' and a2 #>> '{review,status}' = 'declined'
        and s ->> 'explanation_key' = 'points_not_confirmed',
      pg_catalog.format('release: %s/%s; decline: %s/%s; the member then sees %s', a ->> 'status', a #>> '{review,status}',
        a2 ->> 'status', a2 #>> '{review,status}', s ->> 'explanation_key'));

    perform 1;
    -- LC7 and LC8 for this group, before it is undone.
    if pg_temp.la_legacy_rows() <> g_rows or (select coalesce(sum(points), 0) from sim.points_ledger) <> g_sum then
      lc7 := lc7 || 'G6 (H12, J1): legacy rows ' || g_rows || ' then ' || pg_temp.la_legacy_rows() || '; ';
    end if;
    lc8x := lc8x + (select count(*) from sim.points_ledger l
                    where l.created_at >= retired and l.reverses is null and l.source_key not like 'restored:%'
                      and l.action <> all (array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral']));
    lc8y := lc8y + (select count(*) from sim.points_ledger l join social.posts s on s.id = l.post_id
                      join sim.loyalty_awards a on a.member_id = l.member_id and (a.post_id = l.post_id or a.canonical_post_id = l.post_id)
                    where l.reverses is null and s.created_at >= retired);
    raise exception 'la_undo';
  exception when others then
    if sqlerrm <> 'la_undo' then pend := pend || pg_temp.la_mk('G6 (H12, J1)', 'group G6 (H12, J1) ran to the end', false, 'error: ' || sqlerrm); end if;
  end;

  -- Group G7 (J5): its own undone block.
  begin
    ea := pg_temp.la_p(1); ec := array[pg_temp.la_p(6), pg_temp.la_p(7), pg_temp.la_p(8)];
    g_rows := pg_temp.la_legacy_rows(); g_sum := (select coalesce(sum(points), 0) from sim.points_ledger);
    -- J5: daily ceilings (aggregate 10, per creator 5), on a day with no other awards: stops at the ceiling, nothing pending.
    begin
      for k in 1 .. 3 loop
        perform pg_temp.la_join(ea, ec[k], -0.1);
      end loop;
      perform ops.set_loyalty_emergency('founder', 'Acceptance: ceilings test (rolled back)', false, false, 10, 5);
      arr := '[]';
      arr := arr || pg_temp.la_read(ea, pg_temp.la_post(ec[1], 15.01), 15.02);
      arr := arr || pg_temp.la_read(ea, pg_temp.la_post(ec[1], 15.03), 15.04);
      arr := arr || pg_temp.la_read(ea, pg_temp.la_post(ec[2], 15.05), 15.06);
      arr := arr || pg_temp.la_read(ea, pg_temp.la_post(ec[2], 15.07), 15.08);
      arr := arr || pg_temp.la_read(ea, pg_temp.la_post(ec[3], 15.09), 15.10);
      t0 := pg_temp.la_at(15.02);
      pend := pend || pg_temp.la_mk('J5', 'daily ceilings: stops at the ceiling, nothing pending',
        (select string_agg(coalesce(jj.el ->> 'reason', jj.el ->> 'status'), ',' order by jj.o) from pg_catalog.jsonb_array_elements(arr) with ordinality jj(el, o))
          = 'issued,emergency_limit,issued,emergency_limit,emergency_limit'
        and pg_temp.la_sum(arr, 'pending_points') = 0 and pg_temp.la_sum(arr, 'total') = 8,
        pg_catalog.format('5 reads, 2 per creator then a third creator: %s; earned %s, pending %s',
          (select string_agg(coalesce(jj.el ->> 'reason', jj.el ->> 'status'), ',' order by jj.o) from pg_catalog.jsonb_array_elements(arr) with ordinality jj(el, o)),
          pg_temp.la_sum(arr, 'total'), pg_temp.la_sum(arr, 'pending_points')));
      raise exception 'la_undo';
    exception when others then
      if sqlerrm <> 'la_undo' then pend := pend || pg_temp.la_mk('J5', 'ceilings block', false, 'error: ' || sqlerrm); end if;
    end;

    perform 1;
    -- LC7 and LC8 for this group, before it is undone.
    if pg_temp.la_legacy_rows() <> g_rows or (select coalesce(sum(points), 0) from sim.points_ledger) <> g_sum then
      lc7 := lc7 || 'G7 (J5): legacy rows ' || g_rows || ' then ' || pg_temp.la_legacy_rows() || '; ';
    end if;
    lc8x := lc8x + (select count(*) from sim.points_ledger l
                    where l.created_at >= retired and l.reverses is null and l.source_key not like 'restored:%'
                      and l.action <> all (array['qualified_referral', 'qualified_referral_recognition', 'own_audience_referral']));
    lc8y := lc8y + (select count(*) from sim.points_ledger l join social.posts s on s.id = l.post_id
                      join sim.loyalty_awards a on a.member_id = l.member_id and (a.post_id = l.post_id or a.canonical_post_id = l.post_id)
                    where l.reverses is null and s.created_at >= retired);
    raise exception 'la_undo';
  exception when others then
    if sqlerrm <> 'la_undo' then pend := pend || pg_temp.la_mk('G7 (J5)', 'group G7 (J5) ran to the end', false, 'error: ' || sqlerrm); end if;
  end;

  -- X3 (on): referral keeps working, legacy content stays stopped.
  pend := pend || pg_temp.la_mk('X3 on', 'switch on: referral not stopped, likes stopped',
    not sim.legacy_content_stopped('qualified_referral') and sim.legacy_content_stopped('like'),
    pg_catalog.format('qualified_referral stopped %s, like stopped %s', sim.legacy_content_stopped('qualified_referral'), sim.legacy_content_stopped('like')));

  -- X1: a restore is refused while the switch is on.
  begin
    perform ops.restore_legacy_content_awards('founder', 'Acceptance: restore test', 'RESTORE LEGACY CONTENT AWARDS');
    txt := 'accepted';
  exception when others then
    txt := sqlerrm;
  end;
  pend := pend || pg_temp.la_mk('X1', 'restore refused while clique_loyalty is on',
    txt like '%clique_loyalty_on%' and (select retired_at from sim.legacy_handover where id) = retired,
    pg_catalog.format('restore answered: %s; handover unchanged %s', txt, (select retired_at from sim.legacy_handover where id) = retired));

  -- LC7: legacy balances preserved: no group added a legacy ledger row, and nothing else did either.
  pend := pend || pg_temp.la_mk('LC7', 'legacy balances preserved',
    lc7 = '' and pg_temp.la_legacy_rows() = legacy0 and (select coalesce(sum(points), 0) from sim.points_ledger) = legacy_sum0,
    case when lc7 = '' then pg_catalog.format('every group: no legacy row added; legacy rows %s, points %s', legacy0, legacy_sum0) else lc7 end);

  -- LC8: no overlapping engines (check 082 in the data, measured in every group with its data present).
  pend := pend || pg_temp.la_mk('LC8', 'no overlapping engines',
    retired is not null and lc8x = 0 and lc8y = 0,
    pg_catalog.format('handover %s; legacy content awards since, summed over the groups %s; posts in both engines %s', retired, lc8x, lc8y));
  perform pg_temp.la_flush(pend);
end $$;

\echo ''
\echo '=== 2. Acceptance rows (all inside this transaction; rolled back below) ==='
select row_id as "row", criterion, case when pass then 'pass' else 'FAIL' end as result, evidence from la_result order by n;
\echo ''
\echo '=== 3. Not automated: LC9 (on the phone, about 2 minutes; see the instructions) ==='

do $$
declare bad text;
begin
  select string_agg(row_id, ', ' order by n) into bad from la_result where not pass;
  if bad is not null then
    raise notice 'LOYALTY ACCEPTANCE: FAIL (%)', bad;
  elsif (select count(*) from la_result) < 29 then
    raise notice 'LOYALTY ACCEPTANCE: FAIL (only % rows ran)', (select count(*) from la_result);
  else
    raise notice 'LOYALTY ACCEPTANCE: PASS (% rows; nothing kept)', (select count(*) from la_result);
  end if;
end $$;

rollback;
