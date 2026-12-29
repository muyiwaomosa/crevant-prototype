-- TEST ONLY (throwaway databases). SP-PRODUCT-003 v3.1 Package C (20270127100000): reposts and reactions.
--   1. Off by default: nobody can add a take; the setting is always available; members reach no reaction table.
--   2. A take (text, through app_create_post) embeds the original by reference and attributes its creator; idempotent
--      per request id; one per member per original; never on one's own post or on a take; the creator's setting
--      (followers, nobody) is respected; a blocked member cannot add one.
--   3. The cards: the original while live and visible, "removed" once it is deleted, "unavailable" when its creator is
--      blocked; the original creator stays attributed; take counts and take_allowed; the Takes list.
--   4. Persistent attribution: the reaction row cannot be changed or removed directly; the pilot simulation's link is
--      written once (sim.shadow_reaction_links) and follows the same lifetime. Reposting still earns nothing, and no
--      live award, ledger or balance changes.
--
--   F 01 founder   A 02 original creator   R 03 reactor   B 04 a member A blocks   N 05 not a follower of A   X 06 viewer
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a87000' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: pkgc: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
-- A take as member m on post p with request id rq, with a stored video of m's own (v8.3, 20270131970000: reactions are
-- videos). pg_temp.written_take: the same with no video, refused since 20270131970000.
create function pg_temp.clip(m text) returns uuid language plpgsql as $$
declare r jsonb; v uuid;
begin
  r := pg_temp.q(m, 'select to_jsonb(b.upload_id) from public.app_video_upload_begin(2000000, 20000, ''post'') b');
  perform pg_temp.ok(pg_temp.err(r) is null, 'upload by ' || m || ': ' || r::text);
  v := (r #>> '{}')::uuid;
  set local role service_role;
  perform public.svc_video_upload_stored(v, 2000000, 1280, 720, 20000, 'avc1');
  reset role;
  return v;
end $$;
create function pg_temp.take(m text, p uuid, body text, rq text) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_reaction(%L::uuid, %L, %L::uuid, %L::uuid))', p, body,
                                        ('00000000-0000-4000-9000-0000000000' || rq), pg_temp.clip(m)));
$$;
create function pg_temp.written_take(m text, p uuid, body text, rq text) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_reaction(%L::uuid, %L, %L::uuid))', p, body, ('00000000-0000-4000-9000-0000000000' || rq)));
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'pkgc-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06']) n;
reset role;
update public.profiles set username = 'pkgc_' || right(id::text, 2), display_name = 'Package C ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a87000%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('pkgc-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'pkgc-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'pkgc-test') from unnest(array['02', '03', '04', '05', '06']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'pkgc test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'pkgc test: none required');
-- Video posts open (a take is a video since 20270131970000).
update ops.media_settings set video_storage_cap_bytes = 53687091200 where id;
update ops.feature_switches set enabled = true where feature = 'video_posts';
-- R, B and X follow A; N does not.
insert into social.follows (follower_id, creator_id) select pg_temp.u(n), pg_temp.u('02') from unnest(array['03', '04', '06']) n;

create temp table live_before as
select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
       (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow;
create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;

\o
do $$
declare r jsonb; a1 uuid; a2 uuid; t1 uuid;
begin
  -- A publishes two posts through the member's own function.
  r := pg_temp.q('02', $q$select to_jsonb(public.app_create_post('A first post', '00000000-0000-4000-9000-00000000a001'::uuid))$q$);
  perform pg_temp.ok(pg_temp.err(r) is null, 'A posts: ' || r::text);
  a1 := (r #>> '{}')::uuid;
  r := pg_temp.q('02', $q$select to_jsonb(public.app_create_post('A second post', '00000000-0000-4000-9000-00000000a002'::uuid))$q$);
  a2 := (r #>> '{}')::uuid;
  insert into ids values ('a1', a1), ('a2', a2);

  -- 1. Off by default.
  perform pg_temp.ok(not ops.feature_on('reactions'), 'reactions starts off');
  perform pg_temp.ok((pg_temp.q('03', 'select public.app_features()') ->> 'reactions')::boolean = false, 'app_features says reactions is off');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', a1, 'My take', '01')) = 'not_available', 'no take while off');
  r := pg_temp.q('03', pg_catalog.format('select public.app_post_reactions(array[%L::uuid])', a1));
  perform pg_temp.ok((r -> a1::text ->> 'take_allowed')::boolean = false and (r -> a1::text ->> 'takes')::integer = 0
                     and r -> a1::text -> 'reaction' = 'null'::jsonb, 'cards while off: ' || r::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', $q$select to_jsonb(public.app_set_reaction_setting('followers'))$q$)) is null, 'the setting is available while off');
  perform pg_temp.ok(pg_temp.q('02', 'select to_jsonb(public.app_reaction_setting())') #>> '{}' = 'followers', 'the setting is read back');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select to_jsonb(count(*)) from social.reactions')) is not null, 'members reach no reaction table');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', 'select to_jsonb(count(*)) from social.reaction_settings')) is not null, 'members reach no setting table');
  raise notice 'PASS: pkgc: off by default (no take, cards say so); the creator setting is always available; reaction tables closed';

  -- 2. Takes.
  update ops.feature_switches set enabled = true where feature = 'reactions';
  perform pg_temp.ok(pg_temp.err(pg_temp.take('05', a1, 'Not a follower', '02')) = 'reactions_not_allowed', 'followers only: a non-follower is refused');
  r := pg_temp.take('03', a1, 'My take on this', '03');
  perform pg_temp.ok(pg_temp.err(r) is null, 'a follower adds a take: ' || r::text);
  t1 := (r #>> '{}')::uuid;
  insert into ids values ('t1', t1);
  perform pg_temp.ok((select reactor_id = pg_temp.u('03') and original_post_id = a1 and original_creator_id = pg_temp.u('02')
                      from social.reactions where post_id = t1), 'the take is recorded with its original and its creator');
  perform pg_temp.ok((select author_id = pg_temp.u('03') and body = 'My take on this' from social.posts where id = t1), 'the take is the reactor''s own post');
  perform pg_temp.ok(pg_temp.take('03', a1, 'My take on this', '03') #>> '{}' = t1::text, 'the same request returns the same take');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', a2, 'My take on this', '03')) = 'request_reused', 'a request id is not reused for another original');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('03', a1, 'Another take', '04')) = 'already_reacted', 'one take per member per original');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('02', a1, 'Own', '05')) = 'cannot_react_own', 'never on one''s own post');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('06', t1, 'Take on a take', '06')) = 'reaction_of_reaction', 'never on a take');
  perform pg_temp.ok(pg_temp.err(pg_temp.written_take('06', a1, '', '07')) = 'reaction_video_required', 'a take with no video is refused (20270131970000)');
  perform pg_temp.ok((select count(*) from social.posts where author_id = pg_temp.u('06')) = 0, 'a refused take leaves no post');
  perform pg_temp.ok(pg_temp.err(pg_temp.take('06', gen_random_uuid(), 'x', '08')) = 'not_found', 'an unknown post is not found');
  -- Blocks: A blocks B; B can neither see nor take A's posts.
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('02'), pg_temp.u('04'));
  perform pg_temp.ok(pg_temp.err(pg_temp.take('04', a1, 'Blocked', '09')) = 'not_found', 'a blocked member cannot add a take');
  -- Nobody: A says no more takes; the existing one stays.
  perform pg_temp.q('02', $q$select to_jsonb(public.app_set_reaction_setting('nobody'))$q$);
  perform pg_temp.ok(pg_temp.err(pg_temp.take('06', a2, 'X take', '10')) = 'reactions_not_allowed', 'nobody: refused');
  perform pg_temp.ok(exists (select 1 from social.reactions where post_id = t1), 'takes already made stay');
  perform pg_temp.q('02', $q$select to_jsonb(public.app_set_reaction_setting('everyone'))$q$);
  perform pg_temp.ok(pg_temp.err(pg_temp.take('05', a2, 'N take on the second', '11')) is null, 'everyone: a non-follower may add a take');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('03', $q$select to_jsonb(public.app_set_reaction_setting('friends'))$q$)) = 'invalid_request', 'an unknown setting is refused');
  raise notice 'PASS: pkgc: a take is the reactor''s own post with the original embedded and attributed; idempotent per request; one per member per original; not own, not on a take, not empty; the creator''s setting and blocks are respected';

  -- 3. The cards.
  r := pg_temp.q('06', pg_catalog.format('select public.app_post_reactions(array[%L::uuid, %L::uuid, %L::uuid])', a1, a2, t1));
  perform pg_temp.ok((r -> a1::text ->> 'takes')::integer = 1 and (r -> a2::text ->> 'takes')::integer = 1, 'take counts: ' || r::text);
  perform pg_temp.ok((r -> a1::text ->> 'take_allowed')::boolean and not (r -> t1::text ->> 'take_allowed')::boolean, 'take_allowed: ' || r::text);
  perform pg_temp.ok(r -> t1::text -> 'reaction' ->> 'state' = 'available'
                     and r -> t1::text -> 'reaction' -> 'original' ->> 'body' = 'A first post'
                     and r -> t1::text -> 'reaction' -> 'original_creator' ->> 'username' = 'pkgc_02', 'the original is embedded: ' || r::text);
  perform pg_temp.ok(pg_temp.q('03', pg_catalog.format('select public.app_post_reactions(array[%L::uuid])', a1)) -> a1::text ->> 'take_allowed' = 'false',
                     'no second take offered');
  r := pg_temp.q('06', pg_catalog.format('select jsonb_agg(t.id) from public.app_post_takes(%L::uuid) t', a1));
  perform pg_temp.ok(r = pg_catalog.jsonb_build_array(t1), 'the Takes list: ' || r::text);
  perform pg_temp.ok(pg_temp.q('04', pg_catalog.format('select jsonb_agg(t.id) from public.app_post_takes(%L::uuid) t', a1)) = 'null'::jsonb,
                     'the blocked member gets no Takes list for A''s post');
  -- Blocked creator: B sees R's take, but not A's original.
  r := pg_temp.q('04', pg_catalog.format('select public.app_post_reactions(array[%L::uuid])', t1));
  perform pg_temp.ok(r -> t1::text -> 'reaction' ->> 'state' = 'unavailable' and r -> t1::text -> 'reaction' -> 'original' = 'null'::jsonb
                     and r -> t1::text -> 'reaction' -> 'original_creator' = 'null'::jsonb, 'blocked: the original is not shown: ' || r::text);
  -- Deleted original: removed, attribution kept.
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', a1));
  perform pg_temp.ok((select deleted_at is not null from social.posts where id = a1), 'A deleted the first post');
  r := pg_temp.q('06', pg_catalog.format('select public.app_post_reactions(array[%L::uuid])', t1));
  perform pg_temp.ok(r -> t1::text -> 'reaction' ->> 'state' = 'removed' and r -> t1::text -> 'reaction' -> 'original' = 'null'::jsonb
                     and r -> t1::text -> 'reaction' -> 'original_creator' ->> 'username' = 'pkgc_02', 'deleted: removed, creator still attributed: ' || r::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('06', 'select public.app_post_reactions(array_fill(gen_random_uuid(), array[101]))')) = 'invalid_request', 'at most 100 posts');
  raise notice 'PASS: pkgc: cards embed the live, visible original; deleted shows removed, a blocked creator unavailable, the creator stays attributed; take counts, take_allowed and the Takes list';

  -- 4. Persistent attribution, the pilot simulation's link, and nothing live.
  begin
    update social.reactions set original_creator_id = pg_temp.u('06') where post_id = t1;
    perform pg_temp.ok(false, 'the attribution was changed');
  exception when others then
    perform pg_temp.ok(sqlerrm like '%never changes%', 'an attribution change is refused: ' || sqlerrm);
  end;
  begin
    delete from social.reactions where post_id = t1;
    perform pg_temp.ok(false, 'the reaction was removed directly');
  exception when others then
    perform pg_temp.ok(sqlerrm like '%removed only with%', 'a direct removal is refused: ' || sqlerrm);
  end;
  perform pg_temp.ok((select count(*) from sim.shadow_reaction_links) = 2
                     and exists (select 1 from sim.shadow_reaction_links where reaction_post_id = t1 and original_post_id = a1 and original_creator_id = pg_temp.u('02')),
                     'each take is linked once for the pilot simulation');
  -- Erasing the original post: the id becomes null, both attributions stay.
  delete from social.posts where id = a1;
  perform pg_temp.ok((select original_post_id is null and original_creator_id = pg_temp.u('02') from social.reactions where post_id = t1)
                     and (select original_post_id is null and original_creator_id = pg_temp.u('02') from sim.shadow_reaction_links where reaction_post_id = t1),
                     'an erased original leaves the creator attributed');
  -- Erasing the take removes its reaction and link.
  delete from social.posts where id = t1;
  perform pg_temp.ok(not exists (select 1 from social.reactions where post_id = t1) and not exists (select 1 from sim.shadow_reaction_links where reaction_post_id = t1),
                     'an erased take takes its reaction and link with it');
  perform pg_temp.ok((select awards = (select count(*) from sim.loyalty_awards) and ledger = (select count(*) from sim.loyalty_ledger)
                             and points = (select count(*) from sim.points_ledger) and shadow = (select count(*) from sim.shadow_ledger) from live_before),
                     'no live award, ledger or shadow entry changed');
  raise notice 'PASS: pkgc: attribution is persistent (no direct change or removal; an erased original keeps the creator); the pilot simulation''s link is written once; nothing live changed';
end $$;
\o /dev/null

rollback;
