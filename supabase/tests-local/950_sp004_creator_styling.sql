-- TEST ONLY (throwaway databases). SP-PRODUCT-004 2.7 (20270128200000): creator styling.
--   1. Created off. While off, nothing is saved and nothing is read; every post shows as plain text.
--   2. On: only the author, on their own live text post, saves a style; only valid descriptions are accepted (no
--      markup, no unknown values, marks inside the text, one kind never overlapping); the plain style clears it.
--   3. Reading: only live, visible posts; a style that no longer fits an edited text is not returned; nothing while off.
--   4. Members cannot touch the table. No award, ledger, points or shadow entry changes.
--
--   01 founder   02 author   03 another member
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a95000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp004 creator styling: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-0000000095' || rq)::uuid $$;
create function pg_temp.post(m text, body text, rq text) returns uuid language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_post(%L, %L::uuid))', body, pg_temp.rq(rq)));
  perform pg_temp.ok(pg_temp.err(r) is null, 'post by ' || m || ': ' || r::text);
  return (r #>> '{}')::uuid;
end $$;
create function pg_temp.set_style(m text, post uuid, style text) returns text language sql as $$
  select pg_temp.err(pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_set_post_style(%L::uuid, %L::jsonb)) ', post, style)));
$$;
create function pg_temp.styles(m text, post uuid) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select public.app_post_styles(array[%L::uuid])', post));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'sp4s-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03']) n;
reset role;
update public.profiles set username = 'pkgs_' || right(id::text, 2), display_name = 'Styling ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a95000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp4s-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp4s-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'sp4s-test') from unnest(array['02', '03']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'sp4s test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp4s test: none required');

create temp table live_before as
  select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
         (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow;

\o
do $$
declare
  p uuid;
  good text := '{"v":1,"background":"seafoam","align":"center","marks":[{"start":0,"end":5,"kind":"bold"},{"start":6,"end":10,"kind":"cobalt"}]}';
begin
  perform pg_temp.ok(not ops.feature_on('creator_styling'), 'creator_styling is created off');
  perform pg_temp.ok(not has_table_privilege('authenticated', 'social.post_styles', 'SELECT')
                     and not has_table_privilege('authenticated', 'social.post_styles', 'INSERT')
                     and not has_table_privilege('anon', 'social.post_styles', 'SELECT'), 'members cannot touch social.post_styles');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'social.valid_post_style(jsonb, text)', 'EXECUTE'), 'the checker is closed');

  p := pg_temp.post('02', 'Start over, quietly.', '01');
  -- Off.
  perform pg_temp.ok(pg_temp.set_style('02', p, good) = 'not_available', 'nothing is saved while off');
  update ops.feature_switches set enabled = true where feature = 'creator_styling';
  perform pg_temp.ok(pg_temp.set_style('02', p, good) is null, 'the author saves a valid style');
  update ops.feature_switches set enabled = false where feature = 'creator_styling';
  perform pg_temp.ok(pg_temp.styles('03', p) = '{}'::jsonb, 'nothing is read while off');
  update ops.feature_switches set enabled = true where feature = 'creator_styling';
  perform pg_temp.ok(pg_temp.styles('03', p) -> p::text = good::jsonb, 'another member reads it while on: ' || pg_temp.styles('03', p)::text);

  -- Only the author, only valid descriptions.
  perform pg_temp.ok(pg_temp.set_style('03', p, good) = 'not_found', 'nobody else can style the post');
  perform pg_temp.ok(pg_temp.set_style('02', p, '"<b>Start</b>"') = 'invalid_request', 'markup is refused');
  perform pg_temp.ok(pg_temp.set_style('02', p, '{"v":1,"background":"red","align":"left","marks":[]}') = 'invalid_request', 'an unknown background is refused');
  perform pg_temp.ok(pg_temp.set_style('02', p, '{"v":1,"background":"white","align":"left","marks":[],"css":"x"}') = 'invalid_request', 'extra keys are refused');
  perform pg_temp.ok(pg_temp.set_style('02', p, '{"v":1,"background":"white","align":"left","marks":[{"start":0,"end":99,"kind":"bold"}]}') = 'invalid_request', 'a mark past the end is refused');
  perform pg_temp.ok(pg_temp.set_style('02', p, '{"v":1,"background":"white","align":"left","marks":[{"start":0,"end":2.5,"kind":"bold"}]}') = 'invalid_request', 'fractions are refused');
  perform pg_temp.ok(pg_temp.set_style('02', p, '{"v":1,"background":"white","align":"left","marks":[{"start":0,"end":5,"kind":"bold"},{"start":3,"end":8,"kind":"bold"}]}') = 'invalid_request', 'overlapping marks of one kind are refused');
  perform pg_temp.ok(pg_temp.set_style('02', p, '{"v":1,"background":"white","align":"left","marks":[{"start":0,"end":5,"kind":"bold"},{"start":0,"end":5,"kind":"underline"}]}') is null, 'different kinds on the same words are fine');
  perform pg_temp.ok(pg_temp.set_style('02', p, '{"v":1,"background":"midnight","align":"left","marks":[{"start":0,"end":1,"kind":"script"}]}') = 'invalid_request', 'an unknown kind is refused');

  -- The plain style clears it.
  perform pg_temp.ok(pg_temp.set_style('02', p, '{"v":1,"background":"white","align":"left","marks":[]}') is null, 'the plain style is accepted');
  perform pg_temp.ok(not exists (select 1 from social.post_styles where post_id = p), 'and clears the stored style');

  -- An edit that shortens the text: the old style no longer fits and is not returned.
  perform pg_temp.ok(pg_temp.set_style('02', p, good) is null, 'styled again');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_edit_post(%L::uuid, %L, null))', p, 'Hi'))) is null, 'the author edits');
  perform pg_temp.ok(pg_temp.styles('03', p) = '{}'::jsonb, 'a style that no longer fits is not returned');

  -- Deleted posts are never read.
  perform pg_temp.ok(pg_temp.set_style('02', p, '{"v":1,"background":"cobalt","align":"left","marks":[]}') is null, 'a background alone fits any text');
  update social.posts set deleted_at = now() where id = p;
  perform pg_temp.ok(pg_temp.styles('03', p) = '{}'::jsonb, 'a deleted post has no style');
  perform pg_temp.ok(pg_temp.set_style('02', p, good) = 'not_found', 'and cannot be styled');

  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select count(*) from social.post_styles')) is not null, 'members cannot query the table');
  perform pg_temp.ok((select awards = (select count(*) from sim.loyalty_awards) and ledger = (select count(*) from sim.loyalty_ledger)
                             and points = (select count(*) from sim.points_ledger) and shadow = (select count(*) from sim.shadow_ledger) from live_before),
                     'styling changed no award, ledger, points or shadow entry');
  perform pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                 where n.nspname in ('social', 'public') and p.proname in ('valid_post_style', 'app_set_post_style', 'app_post_styles')
                                   and p.prosrc ~ '(sim\.|ledger|points|award)'),
                     'no styling function touches points, awards or ledgers');
  raise notice 'PASS: sp004 creator styling: created off; author only; only valid descriptions; plain clears; edited text drops a style that no longer fits; deleted posts never styled; no award or ledger change';
end $$;
\o /dev/null

rollback;
