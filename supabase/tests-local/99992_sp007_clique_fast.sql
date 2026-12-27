-- TEST ONLY (throwaway databases). SP-PRODUCT-007 Clique strip performance (20270130900000): the stored visual first
-- flag (social.posts.listable) and the strip that reads it.
--   1. The flag follows the rule on every path: a text post (false), a photo post (true), a written take on a photo
--      (true) and on a text post (false), the official account's text post (true while it is
--      the official account; false once it is not).
--   2. The strip with visual_first on gives exactly what the helper-based rule gives (creators, counts, order), and
--      with it off exactly what it gave before; views still count; nothing stored changes.
--
--   01 founder   02 T (text only)   03 V (a photo post and a text post)   04 viewer (follows T, V, R and O)
--   05 R (takes)   06 O (becomes and stops being the official account)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000f1b000' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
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
grant execute on function pg_temp.q(text, text) to authenticated, anon;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL: visual first: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
-- v8.3 (20270131970000): a written take as it was stored before reactions became videos (test only: the reaction
-- functions refuse it now), written directly, to prove existing written takes keep reading as before.
create function pg_temp.legacy_take(m text, original uuid, body text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into social.posts (author_id, body, client_request_id) values (pg_temp.u(m), body, gen_random_uuid()) returning id into v;
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id)
  select v, pg_temp.u(m), s.id, s.author_id from social.posts s where s.id = original;
  return v;
end $$;
-- The ids a listing returns for member m (sql selects rows with an id column).
create function pg_temp.ids(m text, sql text) returns uuid[] language sql as $$
  select coalesce(array(select (x #>> '{}')::uuid from jsonb_array_elements(pg_temp.q(m, 'select coalesce(jsonb_agg(z.id), ''[]''::jsonb) from (' || sql || ') z')) x), '{}') $$;
create function pg_temp.has(a uuid[], p uuid) returns boolean language sql as $$ select p = any (a) $$;
create function pg_temp.stored() returns text language sql as $$
  select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.reactions), (select count(*) from social.reposts),
                   (select count(*) from social.likes), (select count(*) from social.comments), (select count(*) from social.follows),
                   (select count(*) from social.clique_members), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                   (select md5(string_agg(id::text || body || coalesce(media_kind, '') || coalesce(deleted_at::text, ''), ',' order by id)) from social.posts)) $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'cf-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06']) n;
reset role;
update public.profiles set username = 'cfast_' || right(id::text, 2), display_name = 'Clique Fast ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000f1b000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('cf-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'cf-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'cf-test') from unnest(array['02', '03', '04', '05', '06']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'cf test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'cf test: none required');
update ops.feature_switches set enabled = true where feature in ('reactions', 'profile_reactions', 'profile_reposts');
update ops.feature_switches set enabled = false where feature = 'visual_first';
insert into social.follows (follower_id, creator_id, followed_at)
select pg_temp.u('04'), pg_temp.u(c), now() - interval '10 days' from unnest(array['02', '03', '05']) c;
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('05'), pg_temp.u('03'), now() - interval '10 days');
-- Posts, a day old: T's text post, V's text and photo posts, O's text post.
insert into social.follows (follower_id, creator_id, followed_at) values (pg_temp.u('04'), pg_temp.u('06'), now() - interval '10 days');
insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('a1'), pg_temp.u('02'), 'text by T', now() - interval '1 day'),
  (pg_temp.u('a2'), pg_temp.u('03'), 'text by V', now() - interval '1 day'),
  (pg_temp.u('a4'), pg_temp.u('06'), 'text by O', now() - interval '1 day');
insert into social.posts (id, author_id, body, created_at, media_kind) values
  (pg_temp.u('a3'), pg_temp.u('03'), 'photo by V', now() - interval '1 day', 'photo');

\o
do $$
declare
  t_photo uuid; t_text uuid; a jsonb; b jsonb; before text;
  fl boolean;
begin
  perform pg_temp.ok(not (select listable from social.posts where id = pg_temp.u('a1')), 'a text post is not listable');
  perform pg_temp.ok((select listable from social.posts where id = pg_temp.u('a3')), 'a photo post is listable');
  -- Written takes as stored before 20270131970000 (the functions refuse new ones).
  t_photo := pg_temp.legacy_take('05', pg_temp.u('a3'), 'take on the photo');
  t_text := pg_temp.legacy_take('05', pg_temp.u('a2'), 'take on the words');
  perform pg_temp.ok(t_photo is not null and t_text is not null, 'setup: both takes publish');
  perform pg_temp.ok((select listable from social.posts where id = t_photo), 'a written take on a photo is listable');
  perform pg_temp.ok(not (select listable from social.posts where id = t_text), 'a written take on a text post is not listable');
  update social.posts set created_at = now() - interval '1 hour' where id in (t_photo, t_text);
  -- The official account: its posts become listable, and the takes on them are recomputed; and back again.
  -- (One official account at most: whatever is there is set aside inside this transaction and put back after.)
  create temp table cf_official on commit drop as select * from social.official_account;
  delete from social.official_account;
  insert into social.official_account (user_id, username, set_up_by) select pg_temp.u('06'), 'splitpost', 'cf-test';
  perform pg_temp.ok((select listable from social.posts where id = pg_temp.u('a4')), 'the official account''s text post is listable');
  delete from social.official_account where user_id = pg_temp.u('06');
  insert into social.official_account select * from cf_official;
  perform pg_temp.ok(not (select listable from social.posts where id = pg_temp.u('a4')), 'once it is not the official account, its text post is not listable');
  perform pg_temp.ok(not exists (select 1 from social.posts s where s.listable is distinct from social.post_listable_rule(s.id)), 'every post agrees with the rule');

  -- 2. The strip: on, the same as the rule says; off, as before.
  before := pg_temp.stored();
  update ops.feature_switches set enabled = true where feature = 'visual_first';
  a := pg_temp.q('04', 'select coalesce(jsonb_agg(jsonb_build_array(u.id, u.unseen_count) order by u.in_my_clique desc, u.latest_unseen_at desc, u.id), ''[]'') from public.app_unseen_creators() u');
  select coalesce(jsonb_agg(jsonb_build_array(x.author_id, x.n) order by x.latest desc, x.author_id), '[]') into b from (
    select s.author_id, count(*) as n, max(s.created_at) as latest from social.posts s join social.follows f on f.creator_id = s.author_id and f.follower_id = pg_temp.u('04')
    where s.deleted_at is null and s.created_at >= f.followed_at and social.post_listable(s.id)
      and not exists (select 1 from social.post_views v where v.viewer_id = pg_temp.u('04') and v.post_id = s.id)
    group by s.author_id) x;
  perform pg_temp.ok(a = b, 'on: the strip gives what the rule gives: ' || a::text || ' vs ' || b::text);
  perform pg_temp.ok(a @> jsonb_build_array(jsonb_build_array(pg_temp.u('03'), 1)) and not a::text like '%' || pg_temp.u('02') || '%' and not a::text like '%' || pg_temp.u('06') || '%', 'on: V with 1 (the photo), not T or O (text only): ' || a::text);
  insert into social.post_views (viewer_id, post_id, basis) values (pg_temp.u('04'), pg_temp.u('a3'), 'visible');
  a := pg_temp.q('04', 'select coalesce(jsonb_agg(u.id), ''[]'') from public.app_unseen_creators() u');
  perform pg_temp.ok(not a::text like '%' || pg_temp.u('03') || '%', 'on: once V''s photo is seen, V leaves the strip');
  update ops.feature_switches set enabled = false where feature = 'visual_first';
  a := pg_temp.q('04', 'select coalesce(jsonb_agg(jsonb_build_array(u.id, u.unseen_count) order by u.id), ''[]'') from public.app_unseen_creators() u');
  perform pg_temp.ok(a @> jsonb_build_array(jsonb_build_array(pg_temp.u('02'), 1), jsonb_build_array(pg_temp.u('03'), 1), jsonb_build_array(pg_temp.u('06'), 1)), 'off: as before (T 1, V 1: the text post, the photo seen, O 1): ' || a::text);
  perform pg_temp.ok(pg_temp.stored() = before, 'nothing stored changed (the one view apart, which is not in it)');
  raise notice 'PASS: Clique strip performance: the stored flag follows the rule on every path (posts, takes, the official account), and the strip gives what the rule gives with visual_first on and what it gave before with it off';
end $$;

rollback;
