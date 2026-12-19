-- TEST ONLY (throwaway databases). SP-PRODUCT-005D leaderboard categories (20270130100000, founder decisions Dec 18,
-- 2026): Overall, Top Creators, Top Supporters, Rising Members and My Clique. One transaction, rolled back. Proves, from
-- real ledger entries and the real refresh:
--   * the source categories: every source the ledgers record today and every source of the revised engine is mapped
--     (view, supporter -> supporter; creator_share, reaction_share, creator, reaction_original_share,
--     reaction_author_share -> creator; feedback_recognition, legacy -> Overall only; qualified_referral,
--     own_audience_referral, referral -> excluded); only the owner may change them (members, visitors and service_role
--     refused), with an actor label (no email), a reason and a known category; every change recorded, append-only;
--     members and visitors cannot read the tables, the totals or the helpers;
--   * fail closed: an unmapped source (an unknown name, or creator_share unmapped by the setter) counts on no category
--     board, and Overall stays exactly as before for it;
--   * referral points (founder decision Dec 18, 2026) count on no board: not in Overall, Top Creators, Top Supporters,
--     Rising, My Clique or the older board; a new approved referral award changes no total, position, movement or
--     rising mark anywhere;
--   * Overall unchanged: app_champions_category(p, 'overall') answers exactly app_champions_period(p) for every period
--     and caller; the counted entries are exactly those of before without the excluded (referral) ones;
--   * creator and supporter totals separate, a member on both boards with a position within each, feedback recognition
--     in Overall only;
--   * each safeguard in each category: the exact approved privacy version (caller and rows; withdrawing it empties every
--     category), opt-in (never opted in: not shown, may still view), exclusions (founder, tester: never shown; the founder
--     sees nothing), blocks both ways, a held week held in every category until released; other members' points rounded
--     to the nearest 10 half up (1235 -> 1240, 1225 -> 1230, 1224 -> 1220, 5 -> 10, 3 -> 0) with positions from the
--     exact points, the caller's own exact; rising within the category only with at least 10 visible members; Top
--     Creators empty below 5 other visible members; My Clique on Overall only (a category refused); the same output
--     shape; Cache-Control: no-store; not_available while champions_periods is off.
--
--   F 01 founder  02..13 members  T 14 tester  B 16 blocked by V  V 18 viewer  N 19 never opted in  P 20 privacy 1.5 only
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000d99910' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  if m is null then
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
  else
    perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
  execute sql into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.q(text, text) to authenticated, anon;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: sp005 leaderboard categories: %', what; end if;
end $$;
create function pg_temp.cat(m text, scope text, category text) returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_champions_category(%L, %L)', scope, category));
$$;
create function pg_temp.period(m text, scope text) returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_champions_period(%L)', scope));
$$;
-- [[position, name, points], ...] of an answer (or the error).
create function pg_temp.rows_of(r jsonb) returns jsonb language sql as $$
  select case when r ? 'error' then r else
    coalesce((select jsonb_agg(jsonb_build_array((x ->> 'position')::int, x ->> 'display_name', (x ->> 'points')::numeric) order by (x ->> 'position')::int)
              from jsonb_array_elements(r -> 'rows') x), '[]'::jsonb) end;
$$;
create function pg_temp.board(m text, scope text, category text) returns jsonb language sql as $$ select pg_temp.rows_of(pg_temp.cat(m, scope, category)) $$;
create function pg_temp.names(m text, scope text, category text) returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'display_name' order by (x ->> 'position')::int), '{}') from jsonb_array_elements(pg_temp.cat(m, scope, category) -> 'rows') x;
$$;
create function pg_temp.is_empty(r jsonb) returns boolean language sql as $$
  select not (r ? 'error') and r -> 'rows' = '[]'::jsonb and r -> 'me' = 'null'::jsonb and r -> 'rising' = '[]'::jsonb;
$$;
-- Every category view a member can ask for (and the older board), for before and after comparisons.
create function pg_temp.everything(m text) returns jsonb language sql as $$
  select jsonb_build_object(
    'category', (select jsonb_object_agg(s || ':' || c, pg_temp.cat(m, s, c)) from unnest(array['week', 'month', 'all']) s, unnest(array['overall', 'creators', 'supporters']) c),
    'clique', pg_temp.cat(m, 'clique', 'overall'),
    'period', (select jsonb_object_agg(s, pg_temp.period(m, s)) from unnest(array['week', 'month', 'all', 'clique']) s),
    'today', (select jsonb_object_agg(s, pg_temp.q(m, format('select public.app_champions(%L)', s))) from unnest(array['week', 'month', 'all']) s));
$$;
create function pg_temp.totals() returns jsonb language sql as $$
  select jsonb_build_object(
    'overall', (select jsonb_agg(jsonb_build_array(period, period_start, member_id, points) order by period, period_start, member_id) from sim.champions_totals),
    'overall_prev', (select jsonb_agg(jsonb_build_array(period, period_start, member_id, points) order by period, period_start, member_id) from sim.champions_previous_totals),
    'category', (select jsonb_agg(jsonb_build_array(category, period, period_start, member_id, points) order by category, period, period_start, member_id) from sim.champions_category_totals),
    'category_prev', (select jsonb_agg(jsonb_build_array(category, period, period_start, member_id, points) order by category, period, period_start, member_id) from sim.champions_category_previous_totals));
$$;
create function pg_temp.total(m text, category text, period text default 'week') returns numeric language sql as $$
  select case when category = 'overall' then (select t.points from sim.champions_totals t where t.member_id = pg_temp.u(m) and t.period = $3)
              else (select t.points from sim.champions_category_totals t where t.member_id = pg_temp.u(m) and t.category = $2 and t.period = $3) end;
$$;
create function pg_temp.accept(m text, doc text, v text) returns void language sql as $$
  insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
  values (pg_temp.u(m), doc, v, 'lbc-test', now(), 'in_app');
$$;
-- One recognized loyalty entry (an award and its ledger row) of a component, confirmed at the given time.
create function pg_temp.loy(m text, p_component text, p_points int, at timestamptz default now()) returns bigint language plpgsql as $$
declare a bigint; l bigint;
begin
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, qualified_at, outcome, reason, base_points, bonus_points,
                                  config_version, integrity_class, review_due_at)
  values (pg_temp.u(m), gen_random_uuid(), gen_random_uuid(), at, 'issued', null, p_points, 0, 'loyalty-eb2', 'legitimate_high_volume', null)
  returning id into a;
  insert into sim.loyalty_ledger (member_id, award_id, component, status, points, config_version, source_key, created_at)
  values (pg_temp.u(m), a, p_component, 'recognized', p_points, 'loyalty-eb2', 'loyalty:test:' || gen_random_uuid(), at)
  returning id into l;
  return l;
end $$;
-- One legacy ledger entry (referral or recognition), approved after review when it starts pending.
create function pg_temp.pts(m text, p_action text, p_points int, p_status text, p_economy boolean, at timestamptz default now()) returns bigint language plpgsql as $$
declare e bigint;
begin
  insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, economy, created_at)
  values (pg_temp.u(m), p_action, p_points, p_action = 'qualified_referral', p_status, 'gam2-v1', 'test:' || gen_random_uuid(), p_economy, at)
  returning id into e;
  if p_status = 'pending_review' then
    insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key, reverses, economy, created_at)
    select l.member_id, l.action, 0, l.redeemable, 'approved', l.rule_version, 'test:' || gen_random_uuid(), l.id, l.economy, at
    from sim.points_ledger l where l.id = e;
  end if;
  return e;
end $$;
create function pg_temp.events() returns bigint language sql as $$ select count(*) from sim.champions_source_category_events $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'lbc-' || lpad(n::text, 2, '0') || '@example.test', now() - interval '300 days', '{}', now() - interval '300 days'
from generate_series(1, 20) n;
reset role;
update public.profiles set username = 'lbc_' || right(id::text, 2), display_name = 'Cat ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000d99910%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('lbc-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('founder:lbc', null, null, null, null, 'lbc test: none while granting');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'lbc-test');
select ops.grant_member_access(pg_temp.u('14'), 'tester', 'lbc-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'fan', 'lbc-test') from generate_series(2, 20) n where n <> 14;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(n::text, 2, '0')), 'adult-v1', 'test' from generate_series(1, 20) n on conflict do nothing;
select pg_temp.accept(lpad(n::text, 2, '0'), d, '1.0-interim') from generate_series(1, 20) n, unnest(array['terms', 'standards', 'rewards']) d;
select pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.5-interim') from generate_series(1, 20) n;
select pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.6-interim') from generate_series(1, 19) n;
select ops.set_policy_requirements('founder:lbc', '1.0-interim', '1.5-interim', '1.0-interim', '1.0-interim', 'lbc test: 1.5 required');
select ops.set_champions_privacy_versions('founder:lbc', array['1.6-interim'], 'lbc test: the approved notice');
-- Everyone but N chose to appear, long ago.
insert into social.champion_preferences (member_id, show_in_champions, updated_at)
select pg_temp.u(lpad(n::text, 2, '0')), true, now() - interval '70 days' from generate_series(1, 20) n where n <> 19;
-- V's Clique: 02..07, since last month (My Clique stays on Overall).
insert into social.follows (follower_id, creator_id) select pg_temp.u('18'), pg_temp.u(c) from unnest(array['02', '03', '04', '05', '06', '07']) c;
insert into social.clique_members (fan_id, creator_id, added_at)
select pg_temp.u('18'), pg_temp.u(c), now() - interval '30 days' from unnest(array['02', '03', '04', '05', '06', '07']) c;
update ops.feature_switches set enabled = true where feature in ('community_champions', 'champions_periods');

-- The ledgers. This week: supporter (view) points 02 1235, 03 1234, 04 1231, 05 1225, 06 1224, V 1001, 07 1000, 08 999,
-- 09 15, 10 14, 11 5, 12 4, 13 3; creator side 03 1500 (creator_share 1000 and reaction_share 500), 09 1235, 05 40,
-- 06 30, 07 20, 08 10, V 7, 13 5; 11 two approved referrals (10 and 10; never on a board); 12 feedback recognition 50
-- (Overall only). The founder, the tester, B, N and P hold more of both than anyone shown. The previous week: supporter
-- points in the exact reverse order for 02..13 (13 2000 down to 02 900), for movement and rising.
do $$
begin
  perform pg_temp.loy(w.n, 'base', w.pts)
  from (values ('02', 1235), ('03', 1234), ('04', 1231), ('05', 1225), ('06', 1224), ('18', 1001), ('07', 1000), ('08', 999),
               ('09', 15), ('10', 14), ('11', 5), ('12', 4), ('13', 3), ('01', 9000), ('14', 8000), ('16', 600), ('19', 3000), ('20', 5000)) w(n, pts);
  perform pg_temp.loy(w.n, 'creator_share', w.pts)
  from (values ('03', 1000), ('09', 1235), ('05', 40), ('06', 30), ('07', 20), ('08', 10), ('18', 7), ('13', 5),
               ('01', 9000), ('14', 8000), ('16', 600), ('20', 5000)) w(n, pts);
  perform pg_temp.loy('03', 'reaction_share', 500);
  perform pg_temp.pts('11', 'qualified_referral', 10, 'pending_review', true);
  perform pg_temp.pts('11', 'own_audience_referral', 10, 'recognized', true);
  perform pg_temp.pts('12', 'feedback_recognition', 50, 'recognized', false);
  perform pg_temp.loy(lpad(n::text, 2, '0'), 'base', 900 + (n - 2) * 100, now() - interval '7 days') from generate_series(2, 13) n;
  update sim.champions_settings set launched_on = (now() at time zone 'America/Toronto')::date - 200 where id;
  perform sim.champions_refresh();
end $$;
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('18'), pg_temp.u('16'));

-- ===========================================================================
-- 1. The source categories, their setter and history.
do $$
declare r jsonb;
begin
  perform pg_temp.ok((select jsonb_object_agg(earning_source, category) from sim.champions_source_categories)
                     = '{"view": "supporter", "supporter": "supporter", "creator_share": "creator", "reaction_share": "creator", "creator": "creator",
                         "reaction_original_share": "creator", "reaction_author_share": "creator", "feedback_recognition": "overall", "legacy": "overall",
                         "qualified_referral": "excluded", "own_audience_referral": "excluded", "referral": "excluded"}'::jsonb,
                     'the seeded categories');
  perform pg_temp.ok(sim.champions_category_of('view') = 'supporters' and sim.champions_category_of('supporter') = 'supporters'
                     and sim.champions_category_of('creator_share') = 'creators' and sim.champions_category_of('reaction_share') = 'creators'
                     and sim.champions_category_of('creator') = 'creators' and sim.champions_category_of('reaction_original_share') = 'creators'
                     and sim.champions_category_of('reaction_author_share') = 'creators'
                     and sim.champions_category_of('feedback_recognition') is null and sim.champions_category_of('legacy') is null
                     and sim.champions_category_of('qualified_referral') is null and sim.champions_category_of('referral') is null
                     and sim.champions_category_of('brand_new_source') is null and sim.champions_category_of(null) is null,
                     'Top Creators = creator + reactions; Top Supporters = supporter; recognition and legacy Overall only; referral and unknown sources on no category board');
  -- Every source the ledgers can produce today is mapped.
  perform pg_temp.ok(not exists (select 1 from unnest(array['view', 'creator_share', 'reaction_share', 'qualified_referral', 'own_audience_referral', 'feedback_recognition']) s
                                 where not exists (select 1 from sim.champions_source_categories c where c.earning_source = s)),
                     'every source the ledgers record today has a category');
  -- Only the owner.
  r := pg_temp.q('18', 'select ops.set_champions_source_category(''founder:me'', ''view'', ''creator'', ''a member tries'')');
  perform pg_temp.ok(r ->> 'error' ~ 'permission denied', 'a member cannot change a category: ' || r::text);
  r := pg_temp.q(null, 'select ops.set_champions_source_category(''founder:me'', ''view'', ''creator'', ''a visitor tries'')');
  perform pg_temp.ok(r ->> 'error' ~ 'permission denied', 'a visitor cannot change a category: ' || r::text);
  perform pg_temp.ok(not has_function_privilege('service_role', 'ops.set_champions_source_category(text, text, text, text)', 'EXECUTE'), 'service_role cannot either');
  perform pg_temp.ok(pg_temp.q('18', 'select to_jsonb(count(*)) from sim.champions_source_categories') ? 'error'
                     and pg_temp.q(null, 'select to_jsonb(count(*)) from sim.champions_source_categories') ? 'error'
                     and pg_temp.q('18', 'select to_jsonb(count(*)) from sim.champions_source_category_events') ? 'error'
                     and pg_temp.q('18', 'select to_jsonb(count(*)) from sim.champions_category_totals') ? 'error'
                     and pg_temp.q('18', 'select to_jsonb(count(*)) from sim.champions_category_previous_totals') ? 'error'
                     and pg_temp.q('18', 'select to_jsonb(sim.champions_category_of(''view''))') ? 'error'
                     and pg_temp.q('18', 'select to_jsonb(count(*)) from sim.champions_source_entries(now())') ? 'error'
                     and pg_temp.q('18', 'select to_jsonb(count(*)) from sim.champions_category_entries()') ? 'error'
                     and pg_temp.q('18', 'select to_jsonb(count(*)) from sim.champions_counted_entries_all(now())') ? 'error'
                     and pg_temp.q('18', format('select sim.champions_category_board(%L, ''week'', ''creators'')', pg_temp.u('18'))) ? 'error',
                     'members and visitors read no table, total or helper');
  foreach r in array array[
    jsonb_build_array(null, 'view', 'creator', 'why', 'actor_required'), jsonb_build_array('founder@example.test', 'view', 'creator', 'why', 'actor_required'),
    jsonb_build_array('founder:lbc', 'view', 'creator', ' ', 'reason_required'), jsonb_build_array('founder:lbc', 'View', 'creator', 'why', 'invalid_source'),
    jsonb_build_array('founder:lbc', 'view', 'creators', 'why', 'invalid_category'), jsonb_build_array('founder:lbc', 'view', 'boost', 'why', 'invalid_category')] loop
    begin
      perform ops.set_champions_source_category(r ->> 0, r ->> 1, r ->> 2, r ->> 3);
      raise exception 'FAIL: sp005 leaderboard categories: the setter accepted %', r::text;
    exception when others then
      perform pg_temp.ok(sqlerrm = r ->> 4, 'refused ' || r::text || ': ' || sqlerrm);
    end;
  end loop;
  perform pg_temp.ok(pg_temp.events() = 0 and (select category from sim.champions_source_categories where earning_source = 'view') = 'supporter',
                     'refused calls changed and recorded nothing');
  begin
    insert into sim.champions_source_category_events (changed_by, reason, earning_source) values ('x', 'x', 'x');
    update sim.champions_source_category_events set reason = 'y';
    raise exception 'FAIL: sp005 leaderboard categories: the history accepted an update';
  exception when others then
    perform pg_temp.ok(sqlerrm ~ 'append-only', 'the history is append-only: ' || sqlerrm);
  end;
  raise notice 'PASS: sp005 leaderboard categories: every source of today and of the revised engine is mapped (Top Creators = creator + reactions, Top Supporters = supporter, recognition and legacy Overall only, referrals excluded); unknown sources map to no board; only the owner may change a category, with an actor label, a reason and a known category; the history is append-only; members and visitors read nothing';
end $$;

-- ===========================================================================
-- 2. Totals per category, a member on both boards, referral points on no board, Overall unchanged.
do $$
declare s text; m text;
begin
  perform pg_temp.ok(pg_temp.total('03', 'creators') = 1500 and pg_temp.total('03', 'supporters') = 1234 and pg_temp.total('03', 'overall') = 2734,
                     '03 has separate creator (creator_share + reaction_share) and supporter totals, combined in Overall');
  perform pg_temp.ok(pg_temp.total('09', 'creators') = 1235 and pg_temp.total('09', 'supporters') = 15, '09 on both');
  perform pg_temp.ok(pg_temp.total('12', 'supporters') = 4 and pg_temp.total('12', 'creators') is null and pg_temp.total('12', 'overall') = 54,
                     'feedback recognition counts in Overall only');
  perform pg_temp.ok(pg_temp.total('11', 'supporters') = 5 and pg_temp.total('11', 'creators') is null and pg_temp.total('11', 'overall') = 5,
                     'the approved referrals count in no total, not even Overall: ' || coalesce(pg_temp.total('11', 'overall')::text, 'none'));
  perform pg_temp.ok(not exists (select 1 from sim.champions_counted_entries(now() - interval '400 days') e where e.category in ('qualified_referral', 'own_audience_referral'))
                     and (select count(*) from sim.champions_counted_entries_all(now() - interval '400 days') e
                          where e.member_id = pg_temp.u('11') and e.category in ('qualified_referral', 'own_audience_referral')) = 2,
                     'the counted entries leave out the referral entries (still in the unfiltered entries)');
  -- Overall unchanged otherwise: the counted entries are exactly the unfiltered ones without the excluded sources.
  perform pg_temp.ok(not exists ((select * from sim.champions_counted_entries_all(now() - interval '400 days') e
                                  where not exists (select 1 from sim.champions_source_categories c where c.earning_source = e.category and c.category = 'excluded'))
                                 except all (select * from sim.champions_counted_entries(now() - interval '400 days')))
                     and not exists ((select * from sim.champions_counted_entries(now() - interval '400 days'))
                                     except all (select * from sim.champions_counted_entries_all(now() - interval '400 days'))),
                     'the counted entries are exactly the unfiltered ones without referral points');
  perform pg_temp.ok(pg_temp.total('01', 'creators') is null and pg_temp.total('14', 'supporters') is null and pg_temp.total('01', 'overall') is null,
                     'the founder and the tester get no totals');
  perform pg_temp.ok(pg_temp.total('03', 'supporters', 'month') >= 1234 and pg_temp.total('03', 'creators', 'all') = 1500, 'month and all-time too');
  -- Overall through the category function is exactly the Overall board.
  foreach m in array array['02', '03', '09', '11', '18', '19', '20', '01'] loop
    foreach s in array array['week', 'month', 'all', 'clique'] loop
      perform pg_temp.ok(pg_temp.cat(m, s, 'overall') = pg_temp.period(m, s), format('Overall %s for %s is exactly app_champions_period', s, m));
    end loop;
  end loop;
  perform pg_temp.ok(pg_temp.q('18', 'select public.app_champions_category(''week'')') = pg_temp.period('18', 'week'), 'Overall is the default');
  raise notice 'PASS: sp005 leaderboard categories: creator and supporter totals separate and combined in Overall; a member on both boards; recognition in Overall only; referral points in no total; Overall otherwise exactly as before (app_champions_category overall = app_champions_period for every view and caller)';
end $$;

-- ===========================================================================
-- 3. The boards: positions within each category, rounding, safeguards, minimum sizes, rising.
do $$
declare r jsonb; h text;
begin
  -- Top Supporters for V: positions from the exact points, others rounded half up, V exact.
  r := pg_temp.board('18', 'week', 'supporters');
  perform pg_temp.ok(r = '[[1, "Cat 02", 1240], [2, "Cat 03", 1230], [3, "Cat 04", 1230], [4, "Cat 05", 1230], [5, "Cat 06", 1220], [6, "Cat 18", 1001],
                           [7, "Cat 07", 1000], [8, "Cat 08", 1000], [9, "Cat 09", 20], [10, "Cat 10", 10], [11, "Cat 11", 10], [12, "Cat 12", 0], [13, "Cat 13", 0]]'::jsonb,
                     'Top Supporters: exact order, others rounded, V exact: ' || r::text);
  r := pg_temp.cat('18', 'week', 'supporters');
  perform pg_temp.ok(r -> 'me' = '{"position": 6, "points": 1001, "movement": null}'::jsonb, 'V''s own place exact: ' || (r -> 'me')::text);
  perform pg_temp.ok(r -> 'rising' = '[{"display_name": "Cat 02", "gained": 11}, {"display_name": "Cat 03", "gained": 9}, {"display_name": "Cat 04", "gained": 7}]'::jsonb,
                     'rising within Top Supporters (13 visible): ' || (r -> 'rising')::text);
  perform pg_temp.ok((select (x ->> 'movement')::int from jsonb_array_elements(r -> 'rows') x where x ->> 'display_name' = 'Cat 13') = -12,
                     'movement within the category');
  -- Top Creators for V: a different ranking over the same members.
  r := pg_temp.board('18', 'week', 'creators');
  perform pg_temp.ok(r = '[[1, "Cat 03", 1500], [2, "Cat 09", 1240], [3, "Cat 05", 40], [4, "Cat 06", 30], [5, "Cat 07", 20], [6, "Cat 08", 10], [7, "Cat 18", 7], [8, "Cat 13", 10]]'::jsonb,
                     'Top Creators: positions from the exact points (13''s 5 shown as 10, below V''s exact 7): ' || r::text);
  r := pg_temp.cat('18', 'week', 'creators');
  perform pg_temp.ok(r -> 'rising' = '[]'::jsonb and r -> 'me' = '{"position": 7, "points": 7, "movement": null}'::jsonb,
                     'no rising below 10 visible creators; V''s own place exact');
  perform pg_temp.ok('Cat 03' = any (pg_temp.names('18', 'week', 'creators')) and 'Cat 03' = any (pg_temp.names('18', 'week', 'supporters')),
                     'a member appears on both boards');
  -- Same output shape as app_champions_period.
  perform pg_temp.ok((select array_agg(k order by k) from jsonb_object_keys(r) k) = (select array_agg(k order by k) from jsonb_object_keys(pg_temp.period('18', 'week')) k)
                     and (select array_agg(k order by k) from jsonb_object_keys(r -> 'rows' -> 0) k) = array['display_name', 'movement', 'points', 'position', 'rising']
                     and r ->> 'scope' = 'week', 'the same shape as app_champions_period');
  -- Excluded, not opted in, privacy not approved, blocked: never on any board.
  perform pg_temp.ok(not (pg_temp.names('18', 'week', 'creators') && array['Cat 01', 'Cat 14', 'Cat 19', 'Cat 20', 'Cat 16'])
                     and not (pg_temp.names('18', 'week', 'supporters') && array['Cat 01', 'Cat 14', 'Cat 19', 'Cat 20', 'Cat 16'])
                     and not (pg_temp.names('18', 'all', 'creators') && array['Cat 01', 'Cat 14', 'Cat 19', 'Cat 20', 'Cat 16']),
                     'founder, tester, never opted in, unapproved privacy and blocked members are on no category board');
  perform pg_temp.ok(not ('Cat 18' = any (pg_temp.names('16', 'week', 'supporters'))) and 'Cat 02' = any (pg_temp.names('16', 'week', 'supporters')),
                     'the block works both ways');
  perform pg_temp.ok(pg_temp.is_empty(pg_temp.cat('01', 'week', 'creators')) and pg_temp.is_empty(pg_temp.cat('14', 'week', 'supporters'))
                     and pg_temp.is_empty(pg_temp.cat('20', 'week', 'supporters')) and pg_temp.is_empty(pg_temp.cat('20', 'week', 'creators')),
                     'the founder, the tester and a member without the approved notice see nothing');
  r := pg_temp.cat('19', 'week', 'supporters');
  perform pg_temp.ok(jsonb_array_length(r -> 'rows') = 14 and r -> 'me' = 'null'::jsonb and r -> 'show_in_champions' = 'false'::jsonb,
                     'a member who never opted in may view (Q3) but is not shown: ' || r::text);
  -- My Clique: on Overall only.
  perform pg_temp.ok(pg_temp.cat('18', 'clique', 'creators') ->> 'error' = 'invalid_request' and pg_temp.cat('18', 'clique', 'supporters') ->> 'error' = 'invalid_request'
                     and pg_temp.cat('18', 'week', 'everyone') ->> 'error' = 'invalid_request' and pg_temp.cat('18', 'week', null) ->> 'error' = 'invalid_request'
                     and pg_temp.cat('18', 'year', 'creators') ->> 'error' = 'invalid_request',
                     'My Clique is Overall only; unknown categories and periods refused');
  perform pg_temp.ok(jsonb_array_length(pg_temp.cat('18', 'clique', 'overall') -> 'rows') = 7, 'My Clique (6 others) shows on Overall');
  -- No-store, members only, behind the switches.
  r := pg_temp.q('18', 'select jsonb_build_object(''b'', public.app_champions_category(''week'', ''creators''), ''h'', current_setting(''response.headers'', true))');
  perform pg_temp.ok(r ->> 'h' = '[{"Cache-Control": "no-store"}]', 'Cache-Control: no-store: ' || r::text);
  perform pg_temp.ok(pg_temp.q(null, 'select public.app_champions_category(''week'', ''creators'')') ->> 'error' ~ 'permission denied', 'visitors refused');
  update ops.feature_switches set enabled = false where feature = 'champions_periods';
  perform pg_temp.ok(pg_temp.cat('18', 'week', 'creators') ->> 'error' = 'not_available' and pg_temp.cat('18', 'week', 'overall') ->> 'error' = 'not_available',
                     'not_available while champions_periods is off');
  update ops.feature_switches set enabled = true where feature = 'champions_periods';
  update ops.feature_switches set enabled = false where feature = 'community_champions';
  perform pg_temp.ok(pg_temp.cat('18', 'week', 'supporters') ->> 'error' = 'not_available', 'not_available while community_champions is off');
  update ops.feature_switches set enabled = true where feature = 'community_champions';
  raise notice 'PASS: sp005 leaderboard categories: positions within each category from the exact points, others rounded to the nearest 10 half up and the caller exact; rising within the category only with 10 visible; excluded, unapproved, not opted in and blocked members on no board; My Clique on Overall only; the same shape, no-store, members only, behind both switches';
end $$;

-- 3b. Top Creators below 5 other visible members is empty (F3); Top Supporters still shows.
do $$
begin
  update social.champion_preferences set show_in_champions = false where member_id in (pg_temp.u('05'), pg_temp.u('06'), pg_temp.u('07'));
  perform pg_temp.ok(pg_temp.is_empty(pg_temp.cat('18', 'week', 'creators')) and pg_temp.cat('18', 'week', 'creators') -> 'show_in_champions' = 'true'::jsonb,
                     'Top Creators with 4 other visible members is empty');
  perform pg_temp.ok(jsonb_array_length(pg_temp.cat('18', 'week', 'supporters') -> 'rows') = 10, 'Top Supporters still shows (10 visible)');
  perform pg_temp.ok(pg_temp.cat('18', 'week', 'supporters') -> 'rising' <> '[]'::jsonb, '10 visible: rising still shown');
  update social.champion_preferences set show_in_champions = false where member_id = pg_temp.u('08');
  perform pg_temp.ok(pg_temp.cat('18', 'week', 'supporters') -> 'rising' = '[]'::jsonb and jsonb_array_length(pg_temp.cat('18', 'week', 'supporters') -> 'rows') = 9,
                     '9 visible supporters: no rising');
  update social.champion_preferences set show_in_champions = true where member_id in (pg_temp.u('05'), pg_temp.u('06'), pg_temp.u('07'), pg_temp.u('08'));
  perform pg_temp.ok(jsonb_array_length(pg_temp.cat('18', 'week', 'creators') -> 'rows') = 8, 'back to 8 creators');
  raise notice 'PASS: sp005 leaderboard categories: Top Creators is empty below 5 other visible members; rising needs 10 visible in the category';
end $$;

-- 3c. The approved privacy version gates every category, live.
do $$
begin
  perform ops.set_champions_privacy_versions('founder:lbc', null, 'lbc test: withdrawn');
  perform pg_temp.ok(pg_temp.is_empty(pg_temp.cat(m, s, c)), format('withdrawn: %s %s empty for %s', s, c, m))
  from unnest(array['18', '02', '03']) m, unnest(array['week', 'month', 'all']) s, unnest(array['creators', 'supporters', 'overall']) c;
  perform ops.set_champions_privacy_versions('founder:lbc', array['1.6-interim'], 'lbc test: approved again');
  perform pg_temp.ok(jsonb_array_length(pg_temp.cat('18', 'week', 'creators') -> 'rows') = 8, 'approved again: shown again');
  -- A row whose member no longer has the approved version drops out at once (03 keeps only 1.5).
  delete from ops.policy_acceptances where user_id = pg_temp.u('03') and document = 'privacy' and version = '1.6-interim';
  perform pg_temp.ok(not ('Cat 03' = any (pg_temp.names('18', 'week', 'creators'))) and not ('Cat 03' = any (pg_temp.names('18', 'week', 'supporters'))),
                     'a member without the approved version is on neither board, with no refresh');
  perform pg_temp.ok(pg_temp.names('18', 'week', 'creators') = array['Cat 09', 'Cat 05', 'Cat 06', 'Cat 07', 'Cat 08', 'Cat 18', 'Cat 13'], 'the ranks close up');
  perform pg_temp.accept('03', 'privacy', '1.6-interim');
  raise notice 'PASS: sp005 leaderboard categories: the exact approved privacy version gates every category, for the caller and every row, live';
end $$;

-- ===========================================================================
-- 4. Fail closed: an unmapped source counts on no category board; Overall as before.
do $$
declare before_overall jsonb := (select jsonb_agg(jsonb_build_array(period, member_id, points) order by period, member_id) from sim.champions_totals);
begin
  perform ops.set_champions_source_category('founder:lbc', 'creator_share', null, 'lbc test: unmapped');
  perform pg_temp.ok((select before_category = 'creator' and after_category is null and changed_by = 'founder:lbc' and db_session_user = session_user
                      from sim.champions_source_category_events order by id desc limit 1), 'the unmapping is recorded');
  perform sim.champions_refresh();
  perform pg_temp.ok(pg_temp.total('03', 'creators') = 500 and pg_temp.total('09', 'creators') is null and pg_temp.total('05', 'creators') is null,
                     'creator_share unmapped: only reaction_share stays on Top Creators');
  perform pg_temp.ok(pg_temp.total('09', 'supporters') = 15, 'and nothing moves to another board');
  perform pg_temp.ok((select jsonb_agg(jsonb_build_array(period, member_id, points) order by period, member_id) from sim.champions_totals) = before_overall,
                     'Overall exactly as before');
  perform ops.set_champions_source_category('founder:lbc', 'creator_share', 'creator', 'lbc test: mapped again');
  perform sim.champions_refresh();
  perform pg_temp.ok(pg_temp.total('03', 'creators') = 1500 and pg_temp.total('09', 'creators') = 1235, 'mapped again: counted again');
  perform pg_temp.ok(pg_temp.events() = 2, 'two changes recorded');
  raise notice 'PASS: sp005 leaderboard categories: an unmapped source counts on no category board (fail closed) and Overall is unchanged';
end $$;

-- ===========================================================================
-- 5. A held week is held in every category until released.
do $$
begin
  insert into sim.champions_week_holds (member_id, week_start, points, median_points, multiple)
  values (pg_temp.u('09'), sim.champions_week_of(now()), 1250, 10, 3);
  perform sim.champions_refresh();
  perform pg_temp.ok(pg_temp.total('09', 'creators') is null and pg_temp.total('09', 'supporters') is null and pg_temp.total('09', 'overall') is null
                     and pg_temp.total('09', 'creators', 'all') is null,
                     'held: on no board this week, month or all time');
  perform pg_temp.ok(not ('Cat 09' = any (pg_temp.names('18', 'week', 'creators'))), 'held: not shown');
  perform sim.champions_review_week(pg_temp.u('09'), sim.champions_week_of(now()), true, 'founder:lbc', 'lbc test: a real week');
  perform sim.champions_refresh();
  perform pg_temp.ok(pg_temp.total('09', 'creators') = 1235 and pg_temp.total('09', 'supporters') = 15, 'released: on both boards again');
  raise notice 'PASS: sp005 leaderboard categories: a held week is held in every category until released';
end $$;

-- ===========================================================================
-- 6. A referral award changes no board total, position, movement or rising mark (founder decision Dec 18, 2026).
do $$
declare
  t jsonb := pg_temp.totals();
  b jsonb := (select jsonb_object_agg(m, pg_temp.everything(m)) from unnest(array['18', '10', '13', '02']) m);
begin
  -- 10 and 13 would jump to the top of every board if referral points counted; V too.
  perform pg_temp.pts('10', 'qualified_referral', 10, 'pending_review', true);
  perform pg_temp.pts('10', 'own_audience_referral', 5000, 'recognized', true);
  perform pg_temp.pts('13', 'qualified_referral', 10, 'recognized', true, now() - interval '7 days');
  perform pg_temp.pts('18', 'own_audience_referral', 10, 'recognized', true);
  perform sim.champions_refresh();
  perform pg_temp.ok(pg_temp.totals() = t, 'no total changed (Overall, categories, previous)');
  perform pg_temp.ok((select jsonb_object_agg(m, pg_temp.everything(m)) from unnest(array['18', '10', '13', '02']) m) = b,
                     'no answer changed: Overall, Top Creators, Top Supporters, rising, My Clique and the older board');
  raise notice 'PASS: sp005 leaderboard categories: referral awards change no board total, position, movement or rising mark';
end $$;

\o
\echo 'PASS: 9991_sp005_leaderboard_categories.sql'
rollback;
