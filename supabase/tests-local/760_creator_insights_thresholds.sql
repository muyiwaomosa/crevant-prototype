-- TEST ONLY (throwaway databases). SP-ACT-001 viewed-state safeguard condition (20270124100000): the member's creator
-- insights apply the app's small-count minimums on the server, on real follows and views, for the caller only.
-- One transaction, rolled back at the end.
--
-- Proves, through public.app_creator_insights as each creator:
--   below  D (4 followers who all viewed D's post, 4 follows from search): reached null, the post (4 views) left out,
--          sources {} (search 4 folded into other, other left out); the raw counts (ops.creator_insights, owner only)
--          are still 4, 4 views and search 4, so the founder's report of sample creators keeps them;
--   at     C (5 followers who all viewed C's post, 5 follows from search): reached 5, the post (5 views) listed,
--          sources {"search": 5};
--   above  C after a sixth follower viewed: reached 6, 6 views, search 6;
--   own    each creator gets their own insights (followers 5 or 6 for C, 4 for D), exactly the raw insights with the
--          minimums applied; there is no member argument; a visitor cannot call it.
--
-- People (00000000-0000-4000-8000-c1f0000000xx): C 01 creator, D 02 creator, 03..08 members.
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-c1f0000000' || n)::uuid $$;
create function pg_temp.p(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-c1f00000a0' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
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

alter table auth.users add column if not exists banned_until timestamptz;
set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'cit-' || n || '@example.test', now() - interval '12 days', '{}'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08']) n;
reset role;
update public.profiles set username = 'cit_' || right(id::text, 2), display_name = 'Cit ' || right(id::text, 2)
where id in (select pg_temp.u(n) from unnest(array['01', '02', '03', '04', '05', '06', '07', '08']) n);
select ops.set_external_access('cit-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'cit-test') from unnest(array['01', '02', '03', '04', '05', '06', '07', '08']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06', '07', '08']) n
on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'cit test: none required');
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.p('01'), pg_temp.u('01'), 'C on a week of studio notes.', now() - interval '2 days'),
  (pg_temp.p('02'), pg_temp.u('02'), 'D on budgeting in one page.', now() - interval '2 days');
-- C: 03..07 follow (from search) and view C's post. D: 03..06 follow (from search) and view D's post.
insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u(m), pg_temp.u(c), now() - interval '3 days'
from (values ('01', '03'), ('01', '04'), ('01', '05'), ('01', '06'), ('01', '07'),
             ('02', '03'), ('02', '04'), ('02', '05'), ('02', '06')) v(c, m);
insert into social.follow_events (follower_id, creator_id, action, source, occurred_at)
select f.follower_id, f.creator_id, 'followed', 'search', f.followed_at from social.follows f
where f.creator_id in (pg_temp.u('01'), pg_temp.u('02'));
insert into social.post_views (viewer_id, post_id, viewed_at, basis)
select f.follower_id, case when f.creator_id = pg_temp.u('01') then pg_temp.p('01') else pg_temp.p('02') end, now() - interval '1 hour', 'visible'
from social.follows f where f.creator_id in (pg_temp.u('01'), pg_temp.u('02'));
\o

do $$
declare
  c jsonb := pg_temp.q('01', 'select public.app_creator_insights(7)');
  d jsonb := pg_temp.q('02', 'select public.app_creator_insights(7)');
  d_raw jsonb := ops.creator_insights(pg_temp.u('02'), 7);
begin
  perform pg_temp.ok(not (c ? 'error') and not (d ? 'error'), 'both creators get an answer: ' || c::text || ' ' || d::text);
  -- Below: 4.
  perform pg_temp.ok(d #> '{attention,reached}' = 'null'::jsonb and d #> '{attention,top_posts}' = '[]'::jsonb
                     and d #> '{attention,sources}' = '{}'::jsonb and (d ->> 'people_minimum')::int = 5,
                     'below the minimum: reached null, the post with 4 views left out, sources left out: ' || (d -> 'attention')::text);
  perform pg_temp.ok((d_raw #>> '{attention,reached}')::int = 4 and (d_raw #>> '{attention,top_posts,0,views}')::int = 4
                     and d_raw #> '{attention,sources}' = '{"search": 4}'::jsonb,
                     'the raw computation (owner only, the founder''s report) keeps 4: ' || (d_raw -> 'attention')::text);
  -- At: 5.
  perform pg_temp.ok((c #>> '{attention,reached}')::int = 5 and jsonb_array_length(c #> '{attention,top_posts}') = 1
                     and (c #>> '{attention,top_posts,0,views}')::int = 5 and c #> '{attention,sources}' = '{"search": 5}'::jsonb,
                     'at the minimum: reached 5, the post with 5 views listed, search 5: ' || (c -> 'attention')::text);
  -- Own: each creator their own, the raw insights with the minimums applied.
  perform pg_temp.ok((c #>> '{attention,followers}')::int = 5 and (d #>> '{attention,followers}')::int = 4
                     and (c #>> '{attention,top_posts,0,id}')::uuid = pg_temp.p('01') and position(pg_temp.p('01')::text in d::text) = 0
                     and d = ops.creator_insights_thresholded(d_raw, ops.follow_source_minimum())
                     and c = ops.creator_insights_thresholded(ops.creator_insights(pg_temp.u('01'), 7), ops.follow_source_minimum()),
                     'each creator gets their own insights, thresholded');
  perform pg_temp.ok(c::text !~ 'c1f00000000[3-8]|cit-0[3-8]@|cit_0[3-8]', 'no follower is identified');
  perform pg_temp.ok(pg_temp.q('03', 'select public.app_creator_insights(7)') #>> '{attention,followers}' = '0'
                     and pg_temp.q('03', 'select public.app_creator_insights(7)') #> '{attention,reached}' = '0'::jsonb,
                     'a member with no audience sees 0, their own, never another creator''s');
  perform pg_temp.ok(pg_temp.q('03', 'select ops.creator_insights_thresholded(''{}''::jsonb, 5)') ? 'error'
                     and pg_temp.q('03', format('select ops.creator_insights(%L::uuid, 7)', pg_temp.u('01'))) ? 'error',
                     'a member cannot call the raw computation or the helper');
  perform pg_temp.ok(not has_function_privilege('anon', 'public.app_creator_insights(integer)', 'execute'), 'a visitor cannot call it');
end $$;

-- Above: a sixth follower who viewed.
\o /dev/null
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('08'), pg_temp.u('01'), now() - interval '3 days');
insert into social.follow_events (follower_id, creator_id, action, source, occurred_at)
values (pg_temp.u('08'), pg_temp.u('01'), 'followed', 'search', now() - interval '3 days');
insert into social.post_views (viewer_id, post_id, viewed_at, basis) values (pg_temp.u('08'), pg_temp.p('01'), now() - interval '1 hour', 'visible');
\o
do $$
declare c jsonb := pg_temp.q('01', 'select public.app_creator_insights(7)');
begin
  perform pg_temp.ok((c #>> '{attention,reached}')::int = 6 and (c #>> '{attention,top_posts,0,views}')::int = 6
                     and c #> '{attention,sources}' = '{"search": 6}'::jsonb and (c #>> '{attention,followers}')::int = 6,
                     'above the minimum: reached 6, 6 views, search 6: ' || (c -> 'attention')::text);
  raise notice 'PASS: creator insights thresholds: below 5 suppressed (raw kept owner only), at and above 5 shown, each creator their own';
end $$;

rollback;
