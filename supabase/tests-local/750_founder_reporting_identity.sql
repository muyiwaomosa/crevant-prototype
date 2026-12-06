-- TEST ONLY (throwaway databases). SP-ACT-001 founder decision F13 (20270124000000): founder activity separately
-- identifiable in the founder's business validation reports, and the viewed-state safeguard's two exceptions
-- (ops.creator_insights, analytics.activation_member_rows) as members and the founder see them.
-- One transaction, rolled back at the end.
--
-- Proves:
--   F13  app_founder_reporting_classes keeps its figures and adds founder_activity: per fact and class the facts by
--        the founder, with the founder's content and excluding the founder, which add up to the class's events;
--        this week's North Star pairs per class, founder dependent and excluding the founder;
--        app_founder_activation_measures adds the founder's share of class 1: members engaging with the founder's
--        content, follows to the founder, and members activated within 7 days with and without the founder;
--        the North Star pairs (ops.connections) are the same with the founder's activity as before it, apart from
--        the founder-dependent pairs it already flagged; members are refused both reports.
--   Viewed state: a member's own creator insights carry counts, never another member's id, and list only the
--        creator's own posts; the founder's reports carry no member id; members cannot call ops.creator_insights or
--        read the per-member activation rows.
--
-- People (00000000-0000-4000-8000-f13000000xxx):
--   F 001 founder (also a creator)   C 002 genuine creator   G 003 member: follows and reads F and C
--   H 004 member: follows and reads only F                  M 005 member who calls the reports
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-f13000000' || n)::uuid $$;
create function pg_temp.p(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-f130000a0' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
grant execute on function pg_temp.p(text) to authenticated, anon;
-- A query as a member: its jsonb answer, or {"error": ...}.
create function pg_temp.q(m text, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(m), 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute sql into r;
  reset role;
  return coalesce(r, 'null'::jsonb);
exception when others then
  reset role;
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;
grant execute on function pg_temp.q(text, text) to authenticated;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: %', what; end if;
end $$;
-- A figure from a report, 0 when absent.
create function pg_temp.n(r jsonb, path text[]) returns bigint language sql immutable as $$ select coalesce((r #>> path)::bigint, 0) $$;

alter table auth.users add column if not exists banned_until timestamptz;
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'f13-' || n || '@example.test', now() - interval '12 days', '{}'
from unnest(array['001', '002', '003', '004', '005']) n;
reset role;
update public.profiles set username = 'f13_' || right(id::text, 3), display_name = 'F13 ' || right(id::text, 3)
where id in (select pg_temp.u(n) from unnest(array['001', '002', '003', '004', '005']) n);
select ops.set_external_access('f13-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
update ops.member_launch_settings set founder_user_id = pg_temp.u('001') where id;
select ops.grant_member_access(pg_temp.u('001'), 'founder', 'f13-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'f13-test') from unnest(array['002', '003', '004', '005']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['002', '003', '004', '005']) n
on conflict do nothing;
select ops.set_policy_requirements('founder', null, null, null, null, 'f13 test: none required');
-- G and H joined 10 days ago (old enough for the 7-day measures).
update ops.member_access set granted_at = now() - interval '10 days' where user_id in (pg_temp.u('003'), pg_temp.u('004'));
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.p('001'), pg_temp.u('001'), 'Why we are building Splitpost, in one page.', now() - interval '12 days'),
  (pg_temp.p('002'), pg_temp.u('002'), 'A week of studio notes.', now() - interval '12 days');
\o

-- The reports before the scenario (figures are compared as differences: other tests may leave members behind).
create temp table f13_before as
select pg_temp.q('001', 'select public.app_founder_reporting_classes(28)') as rc,
       pg_temp.q('001', 'select public.app_founder_activation_measures()') as am,
       (select jsonb_agg(jsonb_build_array(c.consumer, c.creator, c.test, c.founder_dependent) order by c.consumer, c.creator)
        from ops.connections(ops.week_start(now()), now()) c where not c.founder_dependent) as ns;

\o /dev/null
-- G follows F and C and reads both; H follows and reads only F; F follows C (the founder acting). All this week for
-- the North Star pairs (an open of a followed creator's post), within 7 days of joining for activation.
insert into social.follows (follower_id, creator_id, followed_at) values
  (pg_temp.u('003'), pg_temp.u('001'), now() - interval '9 days'), (pg_temp.u('003'), pg_temp.u('002'), now() - interval '9 days'),
  (pg_temp.u('004'), pg_temp.u('001'), now() - interval '9 days'), (pg_temp.u('001'), pg_temp.u('002'), now() - interval '9 days');
insert into social.follow_events (follower_id, creator_id, action, source, occurred_at) values
  (pg_temp.u('003'), pg_temp.u('001'), 'followed', 'search', now() - interval '9 days'),
  (pg_temp.u('003'), pg_temp.u('002'), 'followed', 'search', now() - interval '9 days'),
  (pg_temp.u('004'), pg_temp.u('001'), 'followed', 'search', now() - interval '9 days'),
  (pg_temp.u('001'), pg_temp.u('002'), 'followed', 'search', now() - interval '9 days');
insert into sim.reading_qualifications (member_id, post_id, author_id, format, source, session_id, rule_version, required_ms, visible_ms, qualified_at)
select m, p, a, 'text', 'reading', gen_random_uuid(), (sim.reading_rules_current()).version, 3000, 3000, now() - interval '8 days'
from (values (pg_temp.u('003'), pg_temp.p('001'), pg_temp.u('001')), (pg_temp.u('003'), pg_temp.p('002'), pg_temp.u('002')),
             (pg_temp.u('004'), pg_temp.p('001'), pg_temp.u('001'))) v(m, p, a);
insert into social.post_views (viewer_id, post_id, basis) values
  (pg_temp.u('003'), pg_temp.p('002'), 'visible'), (pg_temp.u('004'), pg_temp.p('001'), 'visible'), (pg_temp.u('003'), pg_temp.p('001'), 'visible');
-- Opened this week, just before now() (the North Star's period ends before now()).
insert into social.post_opens (viewer_id, post_id, opened_at)
select v, p, greatest(ops.week_start(now()), now() - interval '1 second')
from (values (pg_temp.u('003'), pg_temp.p('002')), (pg_temp.u('003'), pg_temp.p('001')), (pg_temp.u('004'), pg_temp.p('001'))) x(v, p);
\o

-- ---------------------------------------------------------------------------
-- 1. F13: the reporting classes with the founder's share.
do $$
declare
  r0 jsonb := (select rc from f13_before);
  r jsonb := pg_temp.q('001', 'select public.app_founder_reporting_classes(28)');
  fa jsonb := r -> 'founder_activity';
  f text;
  c text;
begin
  perform pg_temp.ok(not (r ? 'error') and r ? 'facts' and r ? 'connections_this_week' and r ? 'class_3_isolation' and r ? 'classes' and r ? 'note'
                     and fa ? 'definition' and (fa ->> 'founder_accounts')::int >= 1, 'every earlier key and founder_activity: ' || left(r::text, 400));
  -- Follows in class 1: G->F, G->C, H->F, F->C. By the founder: F->C. With the founder's content: G->F, H->F. Excluding: G->C.
  perform pg_temp.ok(pg_temp.n(r, '{facts,follow,1,events}') - pg_temp.n(r0, '{facts,follow,1,events}') = 4, 'four new class 1 follows');
  perform pg_temp.ok(pg_temp.n(fa, '{facts,follow,1,by_founder,events}') - pg_temp.n(r0, '{founder_activity,facts,follow,1,by_founder,events}') = 1,
                     'one follow by the founder: ' || (fa #> '{facts,follow,1}')::text);
  perform pg_temp.ok(pg_temp.n(fa, '{facts,follow,1,with_founder_content,events}') - pg_temp.n(r0, '{founder_activity,facts,follow,1,with_founder_content,events}') = 2
                     and pg_temp.n(fa, '{facts,follow,1,with_founder_content,accounts}') - pg_temp.n(r0, '{founder_activity,facts,follow,1,with_founder_content,accounts}') = 2,
                     'two follows of the founder, by two members');
  perform pg_temp.ok(pg_temp.n(fa, '{facts,follow,1,excluding_founder,events}') - pg_temp.n(r0, '{founder_activity,facts,follow,1,excluding_founder,events}') = 1,
                     'one follow without the founder');
  perform pg_temp.ok(pg_temp.n(fa, '{facts,qualified_view,1,with_founder_content,events}') - pg_temp.n(r0, '{founder_activity,facts,qualified_view,1,with_founder_content,events}') = 2
                     and pg_temp.n(fa, '{facts,qualified_view,1,excluding_founder,events}') - pg_temp.n(r0, '{founder_activity,facts,qualified_view,1,excluding_founder,events}') = 1,
                     'qualified views with and without the founder');
  -- The three parts add up to every class's events.
  for f, c in select x.key, y.key from jsonb_each(r -> 'facts') x, jsonb_each(x.value) y loop
    perform pg_temp.ok(pg_temp.n(fa, array['facts', f, c, 'by_founder', 'events']) + pg_temp.n(fa, array['facts', f, c, 'with_founder_content', 'events'])
                       + pg_temp.n(fa, array['facts', f, c, 'excluding_founder', 'events']) = pg_temp.n(r, array['facts', f, c, 'events']),
                       format('the founder parts of %s in class %s add up', f, c));
  end loop;
  -- North Star pairs this week: G-F and H-F are founder dependent, G-C is not.
  perform pg_temp.ok(pg_temp.n(fa, '{connections_this_week,1,founder_dependent}') - pg_temp.n(r0, '{founder_activity,connections_this_week,1,founder_dependent}') = 2
                     and pg_temp.n(fa, '{connections_this_week,1,excluding_founder}') - pg_temp.n(r0, '{founder_activity,connections_this_week,1,excluding_founder}') = 1
                     and pg_temp.n(fa, '{connections_this_week,1,founder_dependent}') + pg_temp.n(fa, '{connections_this_week,1,excluding_founder}')
                         = pg_temp.n(r, '{connections_this_week,1}'),
                     'this week''s pairs, founder dependent and not: ' || (fa -> 'connections_this_week')::text);
  -- The North Star is unchanged: the pairs without the founder gain only G-C; the founder's pairs stay flagged.
  perform pg_temp.ok((select jsonb_agg(jsonb_build_array(c.consumer, c.creator, c.test, c.founder_dependent) order by c.consumer, c.creator)
                      from ops.connections(ops.week_start(now()), now()) c where not c.founder_dependent and not (c.consumer = pg_temp.u('003') and c.creator = pg_temp.u('002')))
                     is not distinct from (select ns from f13_before)
                     and exists (select 1 from ops.connections(ops.week_start(now()), now()) c where c.consumer = pg_temp.u('003') and c.creator = pg_temp.u('001') and c.founder_dependent)
                     and exists (select 1 from ops.connections(ops.week_start(now()), now()) c where c.consumer = pg_temp.u('003') and c.creator = pg_temp.u('002') and not c.founder_dependent),
                     'the North Star keeps the founder''s pairs (flagged founder dependent) and every other pair');
  raise notice 'PASS: F13: the founder''s reporting classes keep every figure and show the founder''s share of each class (by the founder, with the founder''s content, excluding the founder), adding up; the North Star is unchanged';
end $$;

-- ---------------------------------------------------------------------------
-- 2. F13: the activation measures with the founder's share of class 1.
do $$
declare
  a0 jsonb := (select am from f13_before) -> 'founder_activity';
  r jsonb := pg_temp.q('001', 'select public.app_founder_activation_measures()');
  a jsonb := r -> 'founder_activity';
begin
  perform pg_temp.ok(not (r ? 'error') and r ? 'by_class' and r ? 'boost' and r ? 'by_link' and r ? 'registration' and r ? 'definitions'
                     and a ? 'definition' and a -> 'founder_is_measured_member' = 'false'::jsonb, 'every earlier key and founder_activity: ' || coalesce(a::text, 'none'));
  perform pg_temp.ok(not exists (select 1 from analytics.activation_members m where m.user_id = pg_temp.u('001')), 'the founder is never a measured member');
  perform pg_temp.ok(pg_temp.n(a, '{class_1_members_with_founder_content}') - pg_temp.n(a0, '{class_1_members_with_founder_content}') = 2
                     and pg_temp.n(a, '{class_1_follows_to_founder}') - pg_temp.n(a0, '{class_1_follows_to_founder}') = 2
                     and pg_temp.n(a, '{class_1_follows}') - pg_temp.n(a0, '{class_1_follows}') = 3,
                     'G and H engage with the founder''s content; two of three class 1 follows go to the founder: ' || a::text);
  -- G activated with C as well; H only with the founder.
  perform pg_temp.ok(pg_temp.n(a, '{class_1_activated_7d}') - pg_temp.n(a0, '{class_1_activated_7d}') = 2
                     and pg_temp.n(a, '{class_1_activated_7d_excluding_founder}') - pg_temp.n(a0, '{class_1_activated_7d_excluding_founder}') = 1,
                     'two members activated within 7 days, one without the founder: ' || a::text);
  perform pg_temp.ok(pg_temp.n(a, '{class_1_activated_7d}')
                     = (select (x ->> 'activated_7d')::bigint from jsonb_array_elements(r -> 'by_class') x where x ->> 'class_id' = '1'),
                     'the founder block''s class 1 activation is the measure above');
  raise notice 'PASS: F13: the founder''s activation measures show class 1 members engaging with the founder''s content, follows to the founder and activation without the founder';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Viewed state: aggregates only, the member's own, never another member's id.
do $$
declare
  r jsonb;
  ids text[] := array[pg_temp.u('001')::text, pg_temp.u('003')::text, pg_temp.u('004')::text, pg_temp.u('005')::text];
  i text;
begin
  -- C's own insights: counts, and only C's posts.
  r := pg_temp.q('002', 'select public.app_creator_insights(28)');
  -- (Reached 2 is below the minimum, so the member's answer says null since 20270124100000; the raw count is 2.)
  perform pg_temp.ok(not (r ? 'error') and (r #>> '{attention,followers}')::int = 2
                     and (ops.creator_insights(pg_temp.u('002'), 28) #>> '{attention,reached}')::int >= 1, 'C reads their insights: ' || left(r::text, 300));
  foreach i in array ids loop
    perform pg_temp.ok(position(i in r::text) = 0, 'C''s insights carry no other member''s id');
  end loop;
  perform pg_temp.ok((select bool_and((x ->> 'id')::uuid in (select s.id from social.posts s where s.author_id = pg_temp.u('002')))
                      from jsonb_array_elements(r #> '{attention,top_posts}') x) is not false, 'C''s top posts are C''s own');
  -- The founder's reports name no member.
  foreach i in array ids || array[pg_temp.u('002')::text] loop
    perform pg_temp.ok(position(i in pg_temp.q('001', 'select public.app_founder_reporting_classes(28)')::text) = 0
                       and position(i in pg_temp.q('001', 'select public.app_founder_activation_measures()')::text) = 0, 'the founder''s reports carry no member id');
  end loop;
  -- Members: neither report, and not the owner-only readers.
  perform pg_temp.ok(pg_temp.q('005', 'select public.app_founder_reporting_classes(28)') ? 'error'
                     and pg_temp.q('005', 'select public.app_founder_activation_measures()') ? 'error', 'members are refused the founder reports');
  perform pg_temp.ok(pg_temp.q('005', format('select ops.creator_insights(%L, 28)', pg_temp.u('002'))) ->> 'error' ~ 'permission denied',
                     'a member cannot read another creator''s insights');
  perform pg_temp.ok(pg_temp.q('005', 'select to_jsonb(count(*)) from analytics.activation_members') ->> 'error' ~ 'permission denied'
                     and pg_temp.q('005', 'select to_jsonb(count(*)) from analytics.activation_member_rows()') ->> 'error' ~ 'permission denied',
                     'a member cannot read the per-member activation rows');
  raise notice 'PASS: viewed state: a creator''s insights are counts and their own posts, never a member id; the founder''s reports name no member; members reach neither owner-only reader';
end $$;

rollback;
