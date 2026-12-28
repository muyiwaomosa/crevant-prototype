-- TEST ONLY (throwaway databases). Premium redesign v8: Community Champions rows carry the member id (for the public
-- profile photo) and the public interest label (20270131400000, founder decision Dec 25, 2026). One transaction, rolled
-- back. Proves:
--   * the decision is recorded (ops.champions_board_fields: member_id and interest, with the reason and a history
--     row); only the owner may change it; members and visitors cannot read it;
--   * the opt-in wording: app_champions_set_show(true, '2026-12-25') records it; another wording is refused; the
--     earlier app_champions_set_show(boolean) still works and records none; app_champions_opt_in() reports
--     opt_in_wording and the caller's own; the boards keep their top-level shape;
--   * every listed row whose member opted in under the new wording (02..10) carries member_id = the row's member and
--     interest = their first public posting topic; rows of members on the earlier wording (11..14, and 03 after an
--     earlier client turns it on again) stay, without them; rounding, positions, movement and rising are exactly as
--     without the extras; me and the rising list get nothing;
--   * no id for anyone the boards do not list: opted out, privacy version not approved, blocked either way, excluded
--     (founder); none for a moderator-hidden profile, which keeps its row;
--   * withdrawing a field (ops.set_champions_board_fields) removes it from every row at once;
--   * nothing is written to points, awards, ledgers or totals.
--
--   F 01 founder  02..13 ranked members  P 15 privacy 1.5 only  Q 16 privacy 1.5 and 1.7  V 18 the viewer  N 19 never opted in
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000e8e000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: v8 champions avatars: %', what; end if;
end $$;
create function pg_temp.raw(m text, scope text default 'week') returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_champions_period(%L)', scope));
$$;
create function pg_temp.today(m text, period text default 'week') returns jsonb language sql as $$
  select pg_temp.q(m, format('select public.app_champions(%L)', period));
$$;
-- The rows a member sees: [[position, name, points], ...] (or the error), from either board's answer.
create function pg_temp.rows_of(r jsonb) returns jsonb language sql as $$
  select case when r ? 'error' then r else
    coalesce((select jsonb_agg(jsonb_build_array((x ->> 'position')::int, x ->> 'display_name', (x ->> 'points')::bigint) order by (x ->> 'position')::int)
              from jsonb_array_elements(r -> 'rows') x), '[]'::jsonb) end;
$$;
create function pg_temp.board(m text, scope text default 'week') returns jsonb language sql as $$ select pg_temp.rows_of(pg_temp.raw(m, scope)) $$;
create function pg_temp.names(m text, scope text default 'week') returns text[] language sql as $$
  select coalesce(array_agg(x ->> 'display_name' order by (x ->> 'position')::int), '{}') from jsonb_array_elements(pg_temp.raw(m, scope) -> 'rows') x;
$$;
-- Whether every view of both boards is empty for this caller (no rows, no me, no rising).
create function pg_temp.all_empty(m text) returns boolean language sql as $$
  select bool_and(r -> 'rows' = '[]'::jsonb and r -> 'me' = 'null'::jsonb and coalesce(r -> 'rising', '[]'::jsonb) = '[]'::jsonb and not (r ? 'error'))
  from (select pg_temp.raw(m, s) as r from unnest(array['week', 'month', 'all', 'clique']) s
        union all
        select pg_temp.today(m, s) from unnest(array['week', 'month', 'all']) s) x;
$$;
create function pg_temp.show(m text, on_ boolean) returns void language plpgsql as $$
declare r jsonb := pg_temp.q(m, format('select public.app_champions_set_show(%L::boolean)', on_));
begin
  perform pg_temp.ok(not (r ? 'error'), 'member ' || m || ' sets show ' || on_ || ': ' || r::text);
end $$;
create function pg_temp.accept(m text, doc text, v text) returns void language sql as $$
  insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
  values (pg_temp.u(m), doc, v, 'v8ch-test', now(), 'in_app');
$$;
create function pg_temp.events() returns bigint language sql as $$ select count(*) from ops.champions_privacy_version_events $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'v8ch-' || lpad(n::text, 2, '0') || '@example.test', now() - interval '300 days', '{}', now() - interval '300 days'
from generate_series(1, 19) n;
reset role;
update public.profiles set username = 'v8ch_' || right(id::text, 2), display_name = 'Champ ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000e8e000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('v8ch-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('founder:lbd', null, null, null, null, 'lbd test: none while granting');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'v8ch-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'fan', 'v8ch-test') from generate_series(2, 19) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(n::text, 2, '0')), 'adult-v1', 'test' from generate_series(1, 19) n on conflict do nothing;
-- Everyone accepted the documents and privacy 1.5-interim (newer than 1.4, required below); Q also accepted 1.7-interim.
select pg_temp.accept(lpad(n::text, 2, '0'), d, '1.0-interim') from generate_series(1, 19) n, unnest(array['terms', 'standards', 'rewards']) d;
select pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.5-interim') from generate_series(1, 19) n;
select pg_temp.accept('16', 'privacy', '1.7-interim');
select ops.set_policy_requirements('founder:lbd', '1.0-interim', '1.5-interim', '1.0-interim', '1.0-interim', 'lbd test: 1.5 required');

-- The totals (as the refresh would write them). This week, exact: 02 1235, 03 1234, 04 1231, 05 1225, 06 1224, V 1001,
-- 07 1000, 08 999, 09 15, 10 14, 11 5, 12 4, 13 3; P 5000 and Q 4000 (they would top the board if shown); the founder
-- 9000. Month and all-time: the same plus 2000 and 5000. The previous week: the exact reverse for 02..13 (13 2000 down
-- to 02 900), none for V.
update sim.champions_settings set launched_on = (now() at time zone 'America/Toronto')::date - 200 where id;
with w (n, pts) as (values ('01', 9000), ('02', 1235), ('03', 1234), ('04', 1231), ('05', 1225), ('06', 1224), ('18', 1001), ('07', 1000),
                           ('08', 999), ('09', 15), ('10', 14), ('11', 5), ('12', 4), ('13', 3), ('15', 5000), ('16', 4000), ('19', 3000))
insert into sim.champions_totals (period, period_start, member_id, points)
select p.period, case p.period when 'week' then sim.champions_week_of(now()) when 'month' then sim.champions_month_of(now())
                               else (now() at time zone 'America/Toronto')::date - 200 end,
       pg_temp.u(w.n), w.pts + case p.period when 'month' then 2000 when 'all' then 5000 else 0 end
from w, (values ('week'), ('month'), ('all')) p(period);
insert into sim.champions_previous_totals (period, period_start, member_id, points)
select 'week', sim.champions_week_of(now()) - 7, pg_temp.u(lpad(n::text, 2, '0')), 900 + (n - 2) * 100 from generate_series(2, 13) n;
-- Everyone but V and N chose to appear, long ago.
insert into social.champion_preferences (member_id, show_in_champions, updated_at)
select pg_temp.u(lpad(n::text, 2, '0')), true, now() - interval '70 days' from generate_series(1, 16) n;
-- V's Clique: 02..06, since last month.
insert into social.follows (follower_id, creator_id) select pg_temp.u('18'), pg_temp.u(c) from unnest(array['02', '03', '04', '05', '06']) c;
insert into social.clique_members (fan_id, creator_id, added_at)
select pg_temp.u('18'), pg_temp.u(c), now() - interval '30 days' from unnest(array['02', '03', '04', '05', '06']) c;
update ops.feature_switches set enabled = true where feature in ('community_champions', 'champions_periods');

-- 02..10 opted in again under the new wording (11..14 keep the earlier opt-in, no wording recorded).
update social.champion_preferences set opt_in_wording = '2026-12-25' where member_id in (select pg_temp.u(lpad(n::text, 2, '0')) from generate_series(2, 10) n);
select ops.set_champions_privacy_versions('founder:v8ch', array['1.6-interim'], 'v8ch test: 1.6 covers the leaderboard');
select pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.6-interim') from generate_series(1, 14) n;
select pg_temp.accept(n, 'privacy', '1.6-interim') from unnest(array['17', '18', '19']) n;
insert into social.creator_topics (user_id, topic)
select pg_temp.u('02'), s.slug from social.topics s where s.active order by s.sort_order limit 1;
insert into social.creator_topics (user_id, topic)
select pg_temp.u('03'), s.slug from social.topics s where s.active order by s.sort_order offset 1 limit 1;
create function pg_temp.stored() returns text language sql as $$
  select concat_ws('|', (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.loyalty_awards),
                   (select count(*) from sim.recognition_awards), (select count(*) from sim.award_holds), (select count(*) from sim.champions_totals),
                   (select count(*) from sim.champions_previous_totals), (select md5(string_agg(member_id::text || points::text, ',' order by period, period_start, member_id)) from sim.champions_totals),
                   (select count(*) from ops.policy_acceptances)) $$;
-- The board without the extras: what each row would be before 20270131400000.
create function pg_temp.bare(r jsonb) returns jsonb language sql as $$
  select case when r ? 'error' then r else
    jsonb_set(r, '{rows}', coalesce((select jsonb_agg((x - 'member_id' - 'interest') order by (x ->> 'position')::int) from jsonb_array_elements(r -> 'rows') x), '[]'::jsonb)) end $$;
create function pg_temp.all_views(m text) returns jsonb language sql as $$
  select jsonb_agg(r order by k) from (
    select 'p' || s as k, pg_temp.raw(m, s) as r from unnest(array['week', 'month', 'all', 'clique']) s
    union all select 't' || s, pg_temp.today(m, s) from unnest(array['week', 'month', 'all']) s
    union all select 'c' || c || s, pg_temp.q(m, format('select public.app_champions_category(%L, %L)', s, c))
    from unnest(array['week', 'month', 'all']) s, unnest(array['creators', 'supporters']) c) z $$;

\o
do $$
declare
  r jsonb; rowx jsonb; before text := pg_temp.stored(); with_extras jsonb; without jsonb; first_topic text; second_topic text;
begin
  -- 1. The recorded decision.
  perform pg_temp.ok((select array_agg(field order by field) from ops.champions_board_fields) = array['interest', 'member_id']
                     and (select bool_and(reason ~ 'founder approved: member id for public avatar and interest only' and approved_by = 'founder') from ops.champions_board_fields),
                     'the founder''s decision of Dec 25, 2026 is recorded');
  perform pg_temp.ok(exists (select 1 from ops.champions_board_fields_events where after_fields = '["interest", "member_id"]'::jsonb), 'with its history');
  r := pg_temp.q('18', 'select ops.set_champions_board_fields(''founder:me'', array[]::text[], ''a member tries'')');
  perform pg_temp.ok(r ->> 'error' ~ 'permission denied', 'a member cannot change the fields: ' || r::text);
  r := pg_temp.q('18', 'select to_jsonb(count(*)) from ops.champions_board_fields');
  perform pg_temp.ok(r ->> 'error' ~ 'permission denied', 'a member cannot read the fields');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'sim.champions_row_extras(uuid)', 'EXECUTE')
                     and not has_function_privilege('anon', 'sim.champions_row_extras(uuid)', 'EXECUTE'), 'the extras helper is server only');
  begin
    update ops.champions_board_fields_events set reason = 'x';
    raise exception 'FAIL: v8 champions avatars: the history could be changed';
  exception when others then
    perform pg_temp.ok(sqlerrm !~ '^FAIL', 'the history is append-only');
  end;

  -- 2. The opt-in wording.
  r := pg_temp.q('18', 'select public.app_champions_opt_in()');
  perform pg_temp.ok(r = '{"opt_in_wording": "2026-12-25", "show_in_champions": false, "my_opt_in_wording": null}'::jsonb, 'app_champions_opt_in reports the current wording; V has not opted in: ' || r::text);
  perform pg_temp.ok(not (pg_temp.raw('18', 'week') ? 'opt_in_wording') and not (pg_temp.today('18', 'week') ? 'my_opt_in_wording'), 'the boards keep their top-level shape');
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_champions_opt_in()') = '{"opt_in_wording": "2026-12-25", "show_in_champions": true, "my_opt_in_wording": "2026-12-25"}'::jsonb
                     and pg_temp.q('11', 'select public.app_champions_opt_in()') -> 'my_opt_in_wording' = 'null'::jsonb, 'a new-wording and an earlier opt-in, as recorded');
  r := pg_temp.q('18', 'select public.app_champions_set_show(true, ''2020-01-01'')');
  perform pg_temp.ok(r ->> 'error' = 'invalid_request', 'another wording is refused');
  r := pg_temp.q('18', 'select public.app_champions_set_show(true, null)');
  perform pg_temp.ok(r ->> 'error' = 'invalid_request', 'turning it on needs the wording');
  r := pg_temp.q('18', 'select public.app_champions_set_show(true, ''2026-12-25'')');
  perform pg_temp.ok(r = '{"show_in_champions": true, "opt_in_wording": "2026-12-25"}'::jsonb, 'the new wording is recorded: ' || r::text);
  perform pg_temp.ok((select opt_in_wording from social.champion_preferences where member_id = pg_temp.u('18')) = '2026-12-25', 'stored');
  perform pg_temp.ok(pg_temp.q('18', 'select public.app_champions_opt_in()') ->> 'my_opt_in_wording' = '2026-12-25', 'V''s wording is reported');
  r := pg_temp.q('18', 'select public.app_champions_set_show(false, null)');
  perform pg_temp.ok((select not show_in_champions and opt_in_wording is null from social.champion_preferences where member_id = pg_temp.u('18'))
                     and pg_temp.q('18', 'select public.app_champions_opt_in()') -> 'my_opt_in_wording' = 'null'::jsonb, 'turning it off records no wording');
  -- 03 turns it on again from an earlier client: the earlier wording (none recorded).
  r := pg_temp.q('03', 'select public.app_champions_set_show(true)');
  perform pg_temp.ok(r = '{"show_in_champions": true}'::jsonb and (select opt_in_wording is null from social.champion_preferences where member_id = pg_temp.u('03')),
                     'the earlier signature still works and records no wording');
  before := pg_temp.stored();

  -- 3. Listed rows under the new wording carry their own id and interest; earlier opt-ins keep their row without.
  r := pg_temp.raw('18', 'week');
  perform pg_temp.ok(jsonb_array_length(r -> 'rows') >= 10, 'the week board lists the members: ' || r::text);
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(r -> 'rows') x
                                 where x ? 'member_id' and (x ->> 'member_id')::uuid is distinct from (select p.id from public.profiles p where p.display_name = x ->> 'display_name')),
                     'each row''s member_id is that row''s member');
  first_topic := (select s.label from social.topics s where s.active order by s.sort_order limit 1);
  second_topic := (select s.label from social.topics s where s.active order by s.sort_order offset 1 limit 1);
  perform pg_temp.ok((select x ->> 'interest' from jsonb_array_elements(r -> 'rows') x where x ->> 'display_name' = 'Champ 02') = first_topic
                     and not ((select x from jsonb_array_elements(r -> 'rows') x where x ->> 'display_name' = 'Champ 04') ? 'interest')
                     and ((select x from jsonb_array_elements(r -> 'rows') x where x ->> 'display_name' = 'Champ 04') ? 'member_id'),
                     'interest is the first public posting topic, absent without one');
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(r -> 'rows') x
                                 where x ->> 'display_name' in ('Champ 03', 'Champ 11', 'Champ 12', 'Champ 13', 'Champ 14') and (x ? 'member_id' or x ? 'interest'))
                     and (select count(*) from jsonb_array_elements(r -> 'rows') x where x ->> 'display_name' in ('Champ 03', 'Champ 11', 'Champ 12', 'Champ 13')) = 4,
                     'earlier-wording opt-ins (03 again from an earlier client, 11..13) keep their row, without id or interest');
  update social.champion_preferences set opt_in_wording = '2026-12-25' where member_id = pg_temp.u('03');
  perform pg_temp.ok((select x ->> 'interest' from jsonb_array_elements(pg_temp.raw('18', 'week') -> 'rows') x where x ->> 'display_name' = 'Champ 03') = second_topic,
                     'once 03 accepts the new wording, its row carries its interest');
  perform pg_temp.ok((select x ->> 'points' from jsonb_array_elements(r -> 'rows') x where x ->> 'display_name' = 'Champ 02') = '1240'
                     and (select x ->> 'points' from jsonb_array_elements(r -> 'rows') x where x ->> 'display_name' = 'Champ 05') = '1230',
                     'points: other members'' points still rounded to the nearest 10');
  perform pg_temp.ok(not ((r -> 'me') ? 'member_id') and not exists (select 1 from jsonb_array_elements(r -> 'rising') x where x ? 'member_id' or x ? 'interest'),
                     'me and the rising list get nothing');
  -- No id for anyone not listed: P and Q (privacy not approved), N (never opted in), the founder (excluded).
  perform pg_temp.ok(not (pg_temp.all_views('18')::text ~ (pg_temp.u('15')::text || '|' || pg_temp.u('16')::text || '|' || pg_temp.u('19')::text || '|' || pg_temp.u('01')::text)),
                     'no id of an unlisted member in any view');
  perform pg_temp.ok(not exists (select 1 from jsonb_array_elements(pg_temp.all_views('18')) v, jsonb_array_elements(coalesce(v -> 'rows', '[]')) x
                                 where (x ? 'member_id') <> (x ->> 'display_name' in ('Champ 02', 'Champ 03', 'Champ 04', 'Champ 05', 'Champ 06', 'Champ 07', 'Champ 08', 'Champ 09', 'Champ 10'))),
                     'in every view, member_id exactly on the rows of new-wording opt-ins');
  -- Blocked either way: gone with its id.
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('18'), pg_temp.u('04')), (pg_temp.u('05'), pg_temp.u('18'));
  perform pg_temp.ok(not (pg_temp.all_views('18')::text ~ (pg_temp.u('04')::text || '|' || pg_temp.u('05')::text)), 'blocked either way: no row, no id');
  delete from social.blocks where blocker_id in (pg_temp.u('18'), pg_temp.u('05'));
  -- Opted out: gone with its id.
  perform pg_temp.show('06', false);
  perform pg_temp.ok(not (pg_temp.all_views('18')::text ~ pg_temp.u('06')::text), 'opted out: no row, no id');
  r := pg_temp.q('06', 'select public.app_champions_set_show(true, ''2026-12-25'')');
  perform pg_temp.ok(not (r ? 'error'), '06 turns it on again under the new wording');
  -- A moderator-hidden profile keeps its row (as before) without the extras.
  insert into social.profile_details (user_id, hidden_at) values (pg_temp.u('02'), now()) on conflict (user_id) do update set hidden_at = excluded.hidden_at;
  rowx := (select x from jsonb_array_elements(pg_temp.raw('18', 'week') -> 'rows') x where x ->> 'display_name' = 'Champ 02');
  perform pg_temp.ok(rowx is not null and not (rowx ? 'member_id') and not (rowx ? 'interest'), 'a hidden profile: the row without the extras: ' || coalesce(rowx::text, 'none'));
  update social.profile_details set hidden_at = null where user_id = pg_temp.u('02');

  -- 4. Without the fields the boards are exactly as before.
  with_extras := pg_temp.all_views('18');
  perform ops.set_champions_board_fields('founder:v8ch', array['member_id'], 'v8ch test: interest withdrawn');
  perform pg_temp.ok(not (pg_temp.all_views('18')::text ~ '"interest"'), 'interest withdrawn: on no row');
  perform ops.set_champions_board_fields('founder:v8ch', array[]::text[], 'v8ch test: all withdrawn');
  without := pg_temp.all_views('18');
  perform pg_temp.ok(not (without::text ~ '"member_id"|"interest"'), 'all withdrawn: no extras anywhere');
  perform pg_temp.ok((select jsonb_agg(pg_temp.bare(v)) from jsonb_array_elements(with_extras) v) = (select jsonb_agg(pg_temp.bare(v)) from jsonb_array_elements(without) v),
                     'the boards are otherwise identical (positions, rounded points, movement, rising, me)');

  -- 5. Nothing written (since the wording checks above).
  perform pg_temp.ok(pg_temp.stored() = before, 'nothing written to points, awards, ledgers or totals: ' || before || ' then ' || pg_temp.stored());
  raise notice 'PASS: v8 champions avatars: the opt-in wording recorded (new overload, earlier signature records none, app_champions_opt_in reports it, boards keep their shape); the founder''s decision recorded (owner only, append-only history); every listed row of a new-wording opt-in carries its member id and public interest, earlier opt-ins keep their row without, nothing for unlisted (privacy version, opt-out, blocks, exclusion) or hidden profiles, rounding, positions, movement and rising unchanged; withdrawing a field removes it everywhere; nothing written';
end $$;

rollback;
