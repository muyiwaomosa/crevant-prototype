-- TEST ONLY (throwaway databases). SP-PRODUCT-005C (20270129580000): reaction permanence.
--   1. Switch off: every answer as before (no new field), the creator cannot opt in, no acceptance, no permanence,
--      account deletion removes a reaction exactly as before; members reach none of the new tables.
--   2. Prospective only: a take published before the switch (or without the creator's opt-in, or without the author's
--      acceptance for that request) is never permanent.
--   3. Voluntary deletion: a permanent take keeps the original's caption as it was at publication, its photo (links
--      for the original's id), its own engagement; the live engine reads the same state (0 / 100).
--   4. Account deletion: the permanent take keeps the snapshot and the video with no author and no member link; a
--      take that is not permanent is removed as before.
--   5. Overrides: privacy request, copyright takedown, safety and moderation removal each remove the original from
--      the take, delete the snapshot and release the files (final); a moderator's hide removes it, a reversal brings
--      it back (removal_reversed); account deletion while hidden makes the removal final.
--   6. Storage cleanup: files held while a permanent take is live or restorable, released when the last one goes.
--   7. Nothing kept beyond the policy: no member id or name in the retained data, acceptances used once and removed
--      after 24 hours, the opt-in removed when turned off or with the account.
--   8. live_points alone: original_state present for the 50/50 explanation, nothing else.
--
--   F 01 founder  A 02 creator (opts in)  R 03 reactor  S 04 reactor  X 05 viewer  C 06 creator (no opt-in)
--   D 07 creator (opts in, deletes account)  T 08 reactor, then creator  K 09 reactor (deletes account)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000c99500' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.rq(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-00000c9950' || n)::uuid $$;
grant execute on function pg_temp.rq(text) to authenticated, anon;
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
  if cond is not true then raise exception 'FAIL: permanence: %', what; end if;
end $$;
create function pg_temp.err(r jsonb) returns text language sql as $$ select r ->> 'error' $$;
-- v8.3 (20270131970000): reactions are videos. A stored video upload of member m's own, made directly (test only).
create function pg_temp.vclip(m text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at,
                                    duration_ms, codec, declared_bytes)
  values (v, pg_temp.u(m), 'video', pg_temp.u(m) || '/' || v || '.mp4', pg_temp.u(m) || '/' || v || '-poster.jpg', 'stored', 1280, 720,
          2000000, 60000, now(), 20000, 'avc1', 2000000);
  return v;
end $$;
grant execute on function pg_temp.vclip(text) to authenticated;
create function pg_temp.post(m text, body text, rq text) returns uuid language sql as $$
  select (pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_post(%L, %L::uuid))', body, pg_temp.rq(rq))) #>> '{}')::uuid;
$$;
-- With a stored video of m's own (20270131970000). A published take is dated a day earlier, so the many takes here stay
-- under the 5 video posts a day.
create function pg_temp.take(m text, p uuid, body text, rq text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_reaction(%L::uuid, %L, %L::uuid, %L::uuid))', p, body, pg_temp.rq(rq), pg_temp.vclip(m)));
  if pg_temp.err(r) is null and jsonb_typeof(r) = 'string' then
    update social.posts set created_at = created_at - interval '1 day' where id = (r #>> '{}')::uuid and created_at > now() - interval '1 day';
  end if;
  return r;
end $$;
create function pg_temp.accept(m text, p uuid, rq text) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_accept_reaction_permanence(%L::uuid, %L::uuid))', p, pg_temp.rq(rq)));
$$;
create function pg_temp.card(m text, p uuid) returns jsonb language sql as $$
  select pg_temp.q(m, pg_catalog.format('select public.app_post_reactions(array[%L::uuid])', p)) -> p::text;
$$;
create function pg_temp.reaction(m text, p uuid) returns jsonb language sql as $$ select pg_temp.card(m, p) -> 'reaction' $$;
-- A stored photo or video on member m's post p (as the upload path leaves it).
create function pg_temp.media(m text, p uuid, kind text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at, finished_at,
                                    duration_ms, codec, declared_bytes)
  values (v, pg_temp.u(m), kind, pg_temp.u(m) || '/' || v || case when kind = 'video' then '.mp4' else '.jpg' end,
          pg_temp.u(m) || '/' || v || case when kind = 'video' then '-poster.jpg' else '-feed.jpg' end, 'published', 640, 480, 1000, 500, now(), now(),
          case when kind = 'video' then 15000 end, case when kind = 'video' then 'avc1' end, case when kind = 'video' then 1000 end);
  insert into social.post_media (post_id, upload_id, kind, description) values (p, v, kind, 'A described ' || kind);
  update social.posts set media_kind = kind where id = p;
  return v;
end $$;
create function pg_temp.paths(p uuid) returns text[] language sql as $$
  select array[u.full_path, u.feed_path] from social.post_media m join social.media_uploads u on u.id = m.upload_id where m.post_id = p;
$$;
create function pg_temp.claimable(p text[]) returns boolean language sql as $$
  select exists (select 1 from public.svc_media_drain_claim(100) c where c.path = any (p));
$$;
create function pg_temp.attr(viewer text, creator text, p uuid) returns text language sql as $$
  select sim.loyalty_live_attribution(sim.loyalty_live_settings_current(), pg_temp.u(viewer), pg_temp.u(creator), p, 8) ->> 'attribution';
$$;
-- The allocation as exact ratios (reaction / original / withheld), compared as numerics: never rounded.
create function pg_temp.shares(viewer text, creator text, p uuid) returns numeric[] language sql as $$
  select array[(a ->> 'reaction_share')::numeric, (a ->> 'original_share')::numeric, (a ->> 'withheld_share')::numeric]
  from sim.loyalty_live_attribution(sim.loyalty_live_settings_current(), pg_temp.u(viewer), pg_temp.u(creator), p, 8) a;
$$;
create function pg_temp.hide(p uuid) returns void language sql as $$
  update social.posts set hidden_at = now(), deleted_at = now() where id = p;
  insert into ops.moderation_actions (actor_label, action, target_type, target_id) values ('moderator', 'hide', 'post', p);
$$;
create function pg_temp.restore(p uuid) returns void language sql as $$
  update social.posts set hidden_at = null, deleted_at = null where id = p;
  insert into ops.moderation_actions (actor_label, action, target_type, target_id) values ('moderator', 'restore', 'post', p);
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(n), 'perm-' || n || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09']) n;
reset role;
update public.profiles set username = 'perm_' || right(id::text, 2), display_name = 'Permanence ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000c99500%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('perm-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'perm-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'perm-test') from unnest(array['02', '03', '04', '05', '06', '07', '08', '09']) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(n), 'adult-v1', 'test' from unnest(array['01', '02', '03', '04', '05', '06', '07', '08', '09']) n on conflict do nothing;
select ops.set_policy_requirements('fan', null, null, null, null, 'perm test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'perm test: none required');
update ops.feature_switches set enabled = true where feature in ('reactions', 'video_playback');
update ops.feature_switches set enabled = false where feature in ('reaction_permanence', 'live_points');

create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;
create temp table before_counts as
select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
       (select count(*) from sim.points_ledger) points;

-- Video posts open (a take is a video since 20270131970000).
update ops.media_settings set video_storage_cap_bytes = 53687091200 where id;
update ops.feature_switches set enabled = true where feature = 'video_posts';

\o
-- 1. Switch off: as before.
do $$
declare r jsonb; a0 uuid; t0 uuid; c0 uuid; tc uuid;
begin
  a0 := pg_temp.post('02', 'Before the switch', '01');
  perform pg_temp.media('02', a0, 'photo');
  r := pg_temp.take('03', a0, 'A take before the switch', '02');
  perform pg_temp.ok(pg_temp.err(r) is null, 'a take while off: ' || r::text);
  t0 := (r #>> '{}')::uuid;
  insert into ids values ('a0', a0), ('t0', t0);
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(public.app_set_reaction_persistence(true))')) = 'not_available', 'no opt-in while off');
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_reaction_persistence()') = '{"available": false, "keep": false, "notice_version": "permanence-draft-1"}'::jsonb,
                     'the setting reads off: ' || pg_temp.q('02', 'select public.app_reaction_persistence()')::text);
  perform pg_temp.ok(pg_temp.err(pg_temp.accept('04', a0, '03')) = 'not_available', 'no acceptance while off');
  r := pg_temp.card('05', t0);
  perform pg_temp.ok((select array_agg(k order by k) from jsonb_object_keys(r) k) = array['reaction', 'take_allowed', 'takes']
                     and (select array_agg(k order by k) from jsonb_object_keys(r -> 'reaction') k) = array['original', 'original_creator', 'state'],
                     'the card has exactly the earlier fields: ' || r::text);
  perform pg_temp.ok(not (pg_temp.card('05', a0) ? 'permanence_offered'), 'no permanence_offered while off');
  -- Even with an opt-in row present, nothing becomes permanent while off.
  insert into social.reaction_persistence_settings (member_id, notice_version) values (pg_temp.u('06'), 'permanence-draft-1');
  c0 := pg_temp.post('06', 'C post while off', '04');
  tc := (pg_temp.take('03', c0, 'Take on C while off', '05') #>> '{}')::uuid;
  perform pg_temp.ok(not exists (select 1 from social.reaction_permanence), 'nothing is permanent while off');
  delete from social.reaction_persistence_settings where member_id = pg_temp.u('06');
  -- Deleted original: removed, as before; the file is queued and claimable as before.
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', a0));
  r := pg_temp.reaction('05', t0);
  perform pg_temp.ok(r ->> 'state' = 'removed' and r -> 'original' = 'null'::jsonb and not (r ? 'original_state'), 'deleted while off: removed: ' || r::text);
  perform pg_temp.ok(pg_temp.claimable(pg_temp.paths(a0)), 'a deleted original''s file is deleted as before');
  -- Account deletion of C: the take on C's post loses its reaction row exactly as before.
  delete from auth.users where id = pg_temp.u('06');
  perform pg_temp.ok(not exists (select 1 from social.reactions where post_id = tc) and exists (select 1 from social.posts where id = tc and deleted_at is null),
                     'account deletion removes a reaction that is not permanent, as before');
  set role supabase_auth_admin;
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
  values (pg_temp.u('06'), 'perm-06@example.test', now() - interval '60 days', '{}', now() - interval '60 days');
  reset role;
  update public.profiles set username = 'perm_06', display_name = 'Permanence 06' where id = pg_temp.u('06');
  perform ops.grant_member_access(pg_temp.u('06'), 'fan', 'perm-test');
  insert into ops.age_attestations (user_id, wording_version, source) values (pg_temp.u('06'), 'adult-v1', 'test') on conflict do nothing;
  foreach r in array array[to_jsonb('reaction_persistence_settings'::text), to_jsonb('reaction_permanence_acceptances'::text),
                           to_jsonb('retained_originals'::text), to_jsonb('reaction_permanence'::text)] loop
    perform pg_temp.ok(pg_temp.err(pg_temp.q('03', pg_catalog.format('select to_jsonb(count(*)) from social.%I', r #>> '{}'))) is not null,
                       'members reach no ' || (r #>> '{}'));
  end loop;
  raise notice 'PASS: permanence: switch off: cards exactly as before, no opt-in, no acceptance, nothing permanent, deletion and account deletion as before; tables closed';
end $$;

-- 2 and 3. Prospective only; permission refusals; voluntary deletion.
do $$
declare r jsonb; a1 uuid; c1 uuid; t1 uuid; t2 uuid; t3 uuid; t4 uuid; t5 uuid; v jsonb;
begin
  update ops.feature_switches set enabled = true where feature = 'reaction_permanence';
  -- The take made before the switch stays as it was.
  perform pg_temp.ok(pg_temp.reaction('05', (select id from ids where k = 't0')) ->> 'original_state' = 'deleted_by_creator'
                     and (pg_temp.reaction('05', (select id from ids where k = 't0')) ->> 'permanent')::boolean = false
                     and pg_temp.reaction('05', (select id from ids where k = 't0')) ->> 'state' = 'removed', 'a take from before the switch is not permanent');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('02', 'select to_jsonb(public.app_set_reaction_persistence(true))')) is null, 'A opts in');
  perform pg_temp.ok(pg_temp.q('02', 'select public.app_reaction_persistence()') ->> 'keep' = 'true', 'A reads it back');
  a1 := pg_temp.post('02', 'Original caption v1', '10');
  perform pg_temp.media('02', a1, 'photo');
  c1 := pg_temp.post('06', 'C never opted in', '11');
  insert into ids values ('a1', a1), ('c1', c1);
  perform pg_temp.ok((pg_temp.card('03', a1) ->> 'permanence_offered')::boolean and not (pg_temp.card('03', c1) ->> 'permanence_offered')::boolean,
                     'offered on A''s post, not on C''s');
  -- Permission refusals.
  perform pg_temp.ok(pg_temp.err(pg_temp.accept('03', c1, '12')) = 'permanence_not_offered', 'the creator did not opt in: refused');
  perform pg_temp.ok(pg_temp.err(pg_temp.accept('02', a1, '13')) = 'cannot_react_own', 'never on one''s own post');
  perform pg_temp.ok(pg_temp.err(pg_temp.accept('03', null, '13')) = 'invalid_request', 'an original is needed');
  -- Without acceptance: not permanent. With acceptance for another request: not permanent.
  t2 := (pg_temp.take('04', a1, 'S without accepting', '14') #>> '{}')::uuid;
  perform pg_temp.ok(pg_temp.err(pg_temp.accept('08', a1, '15')) is null, 'T accepts for request 15');
  t3 := (pg_temp.take('08', a1, 'T publishes with another request', '16') #>> '{}')::uuid;
  perform pg_temp.ok(not exists (select 1 from social.reaction_permanence where post_id in (t2, t3)), 'no acceptance for this publication: not permanent');
  perform pg_temp.ok(exists (select 1 from social.reaction_permanence_acceptances where member_id = pg_temp.u('08')), 'T''s unused acceptance is kept for now');
  -- C's take: accepted on A's? No: R accepts on A's post and publishes.
  perform pg_temp.ok(pg_temp.err(pg_temp.accept('03', a1, '17')) is null, 'R accepts');
  r := pg_temp.take('03', a1, 'R keeps the original', '17');
  t1 := (r #>> '{}')::uuid;
  perform pg_temp.ok(exists (select 1 from social.reaction_permanence where post_id = t1 and body_snapshot = 'Original caption v1'
                                                                    and notice_version = 'permanence-draft-1'),
                     'R''s take is permanent, with the caption snapshot');
  perform pg_temp.ok(not exists (select 1 from social.reaction_permanence_acceptances where member_id = pg_temp.u('03')), 'the acceptance is used once');
  -- The creator's opt-in turned off later: earlier takes stay permanent, new ones are not offered.
  perform pg_temp.q('02', 'select to_jsonb(public.app_set_reaction_persistence(false))');
  perform pg_temp.ok(not exists (select 1 from social.reaction_persistence_settings where member_id = pg_temp.u('02')), 'turning it off removes the row');
  perform pg_temp.ok(pg_temp.err(pg_temp.accept('05', a1, '18')) = 'permanence_not_offered', 'not offered once the creator turned it off');
  perform pg_temp.q('02', 'select to_jsonb(public.app_set_reaction_persistence(true))');
  insert into ids values ('t1', t1), ('t2', t2), ('t3', t3);
  -- A edits the post: the snapshot shows what R reacted to.
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_edit_post(%L::uuid, %L, null))', a1, 'Original caption v2'));
  r := pg_temp.reaction('05', t1);
  perform pg_temp.ok(r ->> 'original_state' = 'active' and (r ->> 'permanent')::boolean and r -> 'original' ->> 'body' = 'Original caption v2',
                     'while active the live original shows: ' || r::text);
  perform pg_temp.ok(pg_temp.attr('05', '03', t1) = 'reaction_active' and pg_temp.shares('05', '03', t1) = array[0.5, 0.5, 0]::numeric[],
                     'the engine: active, 0.5 / 0.5 exactly');
  -- Engagement on the take is its own.
  perform pg_temp.q('05', pg_catalog.format('select to_jsonb(public.app_like(%L::uuid))', t1));
  -- Voluntary deletion.
  perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', a1));
  r := pg_temp.reaction('05', t1);
  perform pg_temp.ok(r ->> 'state' = 'available' and r ->> 'original_state' = 'deleted_by_creator' and (r ->> 'permanent')::boolean
                     and r -> 'original' ->> 'body' = 'Original caption v1' and (r -> 'original' ->> 'retained')::boolean
                     and r -> 'original' ->> 'author_username' = 'perm_02' and r -> 'original' -> 'media' ->> 'kind' = 'photo'
                     and r -> 'original' -> 'media' ->> 'description' = 'A described photo' and r -> 'original_creator' ->> 'username' = 'perm_02',
                     'deleted: the snapshot and the photo stay: ' || r::text);
  perform pg_temp.ok(pg_temp.reaction('05', t2) ->> 'state' = 'removed' and pg_temp.reaction('05', t2) ->> 'original_state' = 'deleted_by_creator',
                     'S''s take (not permanent) shows the original removed, as before');
  perform pg_temp.ok(pg_temp.attr('05', '03', t1) = 'original_deleted' and pg_temp.attr('05', '04', t2) = 'original_deleted'
                     and pg_temp.shares('05', '03', t1) = array[1, 0, 0]::numeric[],
                     'the engine reads the same state (0 / 100)');
  v := pg_temp.q('05', pg_catalog.format('select jsonb_agg(to_jsonb(x)) from public.app_post_photos(array[%L::uuid]) x', a1));
  perform pg_temp.ok(jsonb_array_length(v) = 1 and v -> 0 ->> 'full_path' = (pg_temp.paths(a1))[1], 'the photo''s links for the original''s id: ' || v::text);
  perform pg_temp.ok(not pg_temp.claimable(pg_temp.paths(a1)) and exists (select 1 from ops.media_deletions where path = (pg_temp.paths(a1))[1]),
                     'the files are queued but held');
  perform pg_temp.ok((select count(*) from social.likes where post_id = t1) = 1 and exists (select 1 from social.posts where id = t1 and deleted_at is null),
                     'the take and its engagement are its own');
  perform pg_temp.ok(not (pg_temp.card('03', a1) is not null), 'the deleted original itself is not a card');
  -- Blocked original creator: unavailable, nothing shown, no links.
  insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('02'), pg_temp.u('05'));
  r := pg_temp.reaction('05', t1);
  perform pg_temp.ok(r ->> 'state' = 'unavailable' and r -> 'original' = 'null'::jsonb and r -> 'original_creator' = 'null'::jsonb, 'blocked: unavailable: ' || r::text);
  perform pg_temp.ok(pg_temp.q('05', pg_catalog.format('select jsonb_agg(to_jsonb(x)) from public.app_post_photos(array[%L::uuid]) x', a1)) = 'null'::jsonb,
                     'blocked: no links');
  delete from social.blocks where blocker_id = pg_temp.u('02') and blocked_id = pg_temp.u('05');
  -- Switch off again: as before (removed), no links; the hold stays.
  update ops.feature_switches set enabled = false where feature = 'reaction_permanence';
  r := pg_temp.reaction('05', t1);
  perform pg_temp.ok(r ->> 'state' = 'removed' and not (r ? 'original_state') and not (r ? 'permanent'), 'off again: as before: ' || r::text);
  perform pg_temp.ok(pg_temp.q('05', pg_catalog.format('select jsonb_agg(to_jsonb(x)) from public.app_post_photos(array[%L::uuid]) x', a1)) = 'null'::jsonb,
                     'off again: no links');
  update ops.feature_switches set enabled = true where feature = 'reaction_permanence';
  raise notice 'PASS: permanence: prospective only (before the switch, without opt-in, without or with another acceptance: not permanent); refusals; voluntary deletion keeps the snapshot, the photo, links and engagement; the engine agrees';
end $$;

-- 4. Account deletion.
do $$
declare r jsonb; d1 uuid; t4 uuid; t5 uuid; v jsonb; p text[];
begin
  perform pg_temp.q('07', 'select to_jsonb(public.app_set_reaction_persistence(true))');
  d1 := pg_temp.post('07', 'D''s video caption', '20');
  perform pg_temp.media('07', d1, 'video');
  p := pg_temp.paths(d1);
  perform pg_temp.accept('03', d1, '21');
  t4 := (pg_temp.take('03', d1, 'R keeps D''s video', '21') #>> '{}')::uuid;
  t5 := (pg_temp.take('04', d1, 'S does not keep it', '22') #>> '{}')::uuid;
  perform pg_temp.ok(exists (select 1 from social.reaction_permanence where post_id = t4), 'R''s take on D''s video is permanent');
  delete from auth.users where id = pg_temp.u('07');
  perform pg_temp.ok((select original_creator_id is null and original_post_id is null from social.reactions where post_id = t4),
                     'the permanent take stays, with no member link');
  perform pg_temp.ok(not exists (select 1 from social.reactions where post_id = t5), 'the take that is not permanent is removed as before');
  perform pg_temp.ok(not exists (select 1 from social.posts where id = d1), 'the original post itself is removed with the account');
  r := pg_temp.reaction('05', t4);
  perform pg_temp.ok(r ->> 'state' = 'available' and r ->> 'original_state' = 'account_deleted' and r -> 'original_creator' = 'null'::jsonb
                     and r -> 'original' -> 'author_id' = 'null'::jsonb and r -> 'original' -> 'author_display_name' = 'null'::jsonb
                     and r -> 'original' ->> 'body' = 'D''s video caption'
                     and r -> 'original' -> 'media' ->> 'kind' = 'video' and (r -> 'original' -> 'media' ->> 'duration_ms')::integer = 15000,
                     'account deleted: the snapshot and the video, no author: ' || r::text);
  perform pg_temp.ok(pg_temp.attr('05', '03', t4) = 'original_account_deleted' and pg_temp.shares('05', '03', t4) = array[1, 0, 0]::numeric[],
                     'the engine: account deleted (0 / 100)');
  v := pg_temp.q('05', pg_catalog.format('select jsonb_agg(to_jsonb(x)) from public.app_post_videos(array[%L::uuid]) x', d1));
  perform pg_temp.ok(jsonb_array_length(v) = 1 and v -> 0 ->> 'video_path' = p[1] and (v -> 0 ->> 'has_poster')::boolean, 'the video''s links: ' || v::text);
  perform pg_temp.ok(exists (select 1 from ops.media_deletions where path = p[1] and reason = 'account deleted') and not pg_temp.claimable(p),
                     'the files are queued with the account and held');
  perform pg_temp.ok(not exists (select 1 from social.reaction_persistence_settings where member_id = pg_temp.u('07')), 'the opt-in went with the account');
  insert into ids values ('d1', d1), ('t4', t4);
  raise notice 'PASS: permanence: account deletion keeps the permanent take''s snapshot and video with no author or member link (engine: account deleted); other takes removed as before';
end $$;

-- 5. Overrides, moderation, reversal.
do $$
declare r jsonb; o uuid; t uuid; p text[]; w text; n integer := 30; h uuid; th uuid; v uuid;
begin
  foreach w in array array['privacy_request', 'copyright_takedown', 'safety', 'moderation_removal'] loop
    o := pg_temp.post('02', 'Original for ' || w, n::text);
    perform pg_temp.media('02', o, 'photo');
    p := pg_temp.paths(o);
    perform pg_temp.accept('03', o, (n + 1)::text);
    t := (pg_temp.take('03', o, 'Take for ' || w, (n + 1)::text) #>> '{}')::uuid;
    perform pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', o));
    perform pg_temp.ok(pg_temp.reaction('05', t) ->> 'state' = 'available', w || ': kept before the override');
    begin
      perform ops.reaction_original_override('founder', o, w, 'remove it');
      perform pg_temp.ok(false, 'an override without the phrase');
    exception when others then
      perform pg_temp.ok(sqlerrm like '%REMOVE ORIGINAL FROM REACTIONS%', 'the phrase is required: ' || sqlerrm);
    end;
    perform pg_temp.ok(ops.reaction_original_override('founder', o, w, 'REMOVE ORIGINAL FROM REACTIONS'), w || ': applied');
    r := pg_temp.reaction('05', t);
    perform pg_temp.ok(r ->> 'state' = 'removed' and r -> 'original' = 'null'::jsonb
                       and r ->> 'original_state' = case when w = 'privacy_request' then 'removed_on_request' else 'removed_by_moderation' end,
                       w || ': removed from the take: ' || r::text);
    perform pg_temp.ok(pg_temp.attr('05', '03', t) = case when w = 'privacy_request' then 'original_deleted' else 'original_removed_by_moderation' end,
                       w || ': the engine agrees');
    perform pg_temp.ok((select body_snapshot is null from social.reaction_permanence where post_id = t)
                       and (select state = 'released' and full_path is null and description is null and override = w from social.retained_originals where original_post_id = o),
                       w || ': snapshot deleted, retained data cleared');
    perform pg_temp.ok(pg_temp.claimable(p), w || ': the files are released to the drain');
    perform pg_temp.ok(pg_temp.q('05', pg_catalog.format('select jsonb_agg(to_jsonb(x)) from public.app_post_photos(array[%L::uuid]) x', o)) = 'null'::jsonb,
                       w || ': no links');
    perform pg_temp.ok(not ops.reaction_original_override('founder', o, w, 'REMOVE ORIGINAL FROM REACTIONS'), w || ': a second override changes nothing');
    n := n + 2;
  end loop;
  -- An override on a live original wins too, and is final: a later take is not offered permanence.
  o := pg_temp.post('02', 'Live original', '40');
  perform pg_temp.media('02', o, 'photo');
  perform pg_temp.accept('03', o, '41');
  t := (pg_temp.take('03', o, 'Take on a live original', '41') #>> '{}')::uuid;
  perform ops.reaction_original_override('founder', o, 'copyright_takedown', 'REMOVE ORIGINAL FROM REACTIONS');
  perform pg_temp.ok(pg_temp.reaction('05', t) ->> 'state' = 'removed' and pg_temp.reaction('05', t) ->> 'original_state' = 'removed_by_moderation',
                     'an override on a live original removes it from the take');
  perform pg_temp.ok(pg_temp.err(pg_temp.accept('04', o, '42')) = 'permanence_not_offered', 'final: no later permanence');
  perform pg_temp.ok(exists (select 1 from social.posts where id = o and deleted_at is null)
                     and not exists (select 1 from ops.media_deletions where path = any (pg_temp.paths(o))),
                     'a live original''s files are never queued');
  -- A member override (for example an under-18 closure, before the account is deleted).
  perform pg_temp.ok(ops.reaction_member_originals_override('founder', pg_temp.u('02'), 'safety', 'REMOVE ORIGINAL FROM REACTIONS') > 0
                     and pg_temp.reaction('05', (select id from ids where k = 't1')) ->> 'original_state' = 'removed_by_moderation',
                     'a member override removes every original of theirs');
  -- Moderator hide of a live original, and its reversal.
  h := pg_temp.post('08', 'T''s original', '50');
  insert into social.reaction_persistence_settings (member_id, notice_version) values (pg_temp.u('08'), 'permanence-draft-1');
  perform pg_temp.media('08', h, 'photo');
  perform pg_temp.accept('04', h, '51');
  th := (pg_temp.take('04', h, 'S keeps T''s original', '51') #>> '{}')::uuid;
  perform pg_temp.hide(h);
  r := pg_temp.reaction('05', th);
  perform pg_temp.ok(r ->> 'state' = 'removed' and r ->> 'original_state' = 'removed_by_moderation'
                     and (select moderation_hidden_at is not null and state = 'retained' from social.retained_originals where original_post_id = h)
                     and (select body_snapshot is not null from social.reaction_permanence where post_id = th),
                     'hidden: removed from the take, kept for a reversal: ' || r::text);
  perform pg_temp.ok(pg_temp.attr('05', '04', th) = 'original_removed_by_moderation' and pg_temp.shares('05', '04', th) = array[0.5, 0, 0.5]::numeric[],
                     'hidden: the engine withholds the original''s 0.5');
  perform pg_temp.restore(h);
  r := pg_temp.reaction('05', th);
  perform pg_temp.ok(r ->> 'state' = 'available' and r ->> 'original_state' = 'removal_reversed' and r -> 'original' ->> 'body' = 'T''s original',
                     'reversed: the original is back: ' || r::text);
  perform pg_temp.ok(pg_temp.attr('05', '04', th) = 'reaction_active' and pg_temp.shares('05', '04', th) = array[0.5, 0.5, 0]::numeric[],
                     'reversed: the engine shares again');
  -- Hidden, then the creator deletes the account: the removal is final.
  perform pg_temp.hide(h);
  p := pg_temp.paths(h);
  delete from auth.users where id = pg_temp.u('08');
  r := pg_temp.reaction('05', th);
  perform pg_temp.ok(r ->> 'state' = 'removed' and r ->> 'original_state' = 'removed_by_moderation'
                     and (select override = 'moderation_removal' and state = 'released' from social.retained_originals where original_post_id = h)
                     and (select body_snapshot is null from social.reaction_permanence where post_id = th),
                     'hidden at account deletion: removal final, snapshot deleted: ' || r::text);
  raise notice 'PASS: permanence: privacy request, copyright takedown, safety and moderation removal each remove the original, delete the snapshot and release the files (final, also on a live original, also for a member); a hide removes, a reversal restores (removal_reversed); hidden at account deletion is final';
end $$;

-- 6. Storage cleanup and 7. data kept.
do $$
declare o uuid; t1 uuid; t2 uuid; p text[];
begin
  insert into social.reaction_persistence_settings (member_id, notice_version) values (pg_temp.u('06'), 'permanence-draft-1') on conflict do nothing;
  o := pg_temp.post('06', 'Kept by two takes', '60');
  perform pg_temp.media('06', o, 'photo');
  p := pg_temp.paths(o);
  perform pg_temp.accept('03', o, '61');
  t1 := (pg_temp.take('03', o, 'First keeper', '61') #>> '{}')::uuid;
  perform pg_temp.accept('09', o, '62');
  t2 := (pg_temp.take('09', o, 'Second keeper', '62') #>> '{}')::uuid;
  perform pg_temp.q('06', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', o));
  perform pg_temp.q('03', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', t1));
  perform pg_temp.ok((select state = 'retained' from social.retained_originals where original_post_id = o) and not pg_temp.claimable(p),
                     'one permanent take left: still held');
  -- The last take hidden by a moderator (restorable): still held.
  perform pg_temp.hide(t2);
  perform pg_temp.ok((select state = 'retained' from social.retained_originals where original_post_id = o) and not pg_temp.claimable(p),
                     'the last take hidden (restorable): still held');
  perform pg_temp.restore(t2);
  -- The last take's author deletes their account: released.
  delete from auth.users where id = pg_temp.u('09');
  perform pg_temp.ok((select state = 'released' and full_path is null and media_kind is null and width is null and description is null
                      from social.retained_originals where original_post_id = o), 'the last take gone: released');
  perform pg_temp.ok((select body_snapshot is null from social.reaction_permanence where post_id = t1), 'every snapshot deleted');
  perform pg_temp.ok(pg_temp.claimable(p), 'the files go to the drain');
  -- Nothing kept beyond the policy.
  perform pg_temp.ok((select array_agg(column_name::text order by column_name) from information_schema.columns
                      where table_schema = 'social' and table_name = 'retained_originals')
                     = array['bucket', 'description', 'duration_ms', 'feed_path', 'full_bytes', 'full_path', 'has_poster', 'height', 'media_kind',
                             'moderation_hidden_at', 'original_created_at', 'original_post_id', 'override', 'override_at', 'override_by',
                             'released_at', 'retained_at', 'state', 'width'],
                     'retained originals hold no member id, name or avatar');
  perform pg_temp.ok((select array_agg(column_name::text order by column_name) from information_schema.columns
                      where table_schema = 'social' and table_name = 'reaction_permanence')
                     = array['accepted_at', 'body_snapshot', 'created_at', 'creator_opted_in_at', 'notice_version', 'original_post_id', 'post_id'],
                     'a permanent reaction holds only the snapshot and the acceptance');
  perform pg_temp.ok(not exists (select 1 from social.reaction_permanence k join social.retained_originals t on t.original_post_id = k.original_post_id
                                 where t.state = 'released' and k.body_snapshot is not null), 'no snapshot outlives its release');
  -- Acceptances: unused ones go after 24 hours (the drain), and with the account.
  update social.reaction_permanence_acceptances set accepted_at = now() - interval '25 hours' where member_id = pg_temp.u('08');
  insert into social.reaction_permanence_acceptances (member_id, request_id, original_post_id, notice_version, accepted_at)
  values (pg_temp.u('05'), pg_temp.rq('70'), o, 'permanence-draft-1', now() - interval '25 hours');
  perform 1 from public.svc_media_drain_claim(1);
  perform pg_temp.ok(not exists (select 1 from social.reaction_permanence_acceptances where accepted_at < now() - interval '24 hours'),
                     'unused acceptances are deleted after 24 hours');
  perform pg_temp.ok(not exists (select 1 from social.reaction_permanence_acceptances a left join auth.users u on u.id = a.member_id where u.id is null),
                     'no acceptance outlives its account');
  perform pg_temp.ok((select awards = (select count(*) from sim.loyalty_awards) and ledger = (select count(*) from sim.loyalty_ledger)
                             and points = (select count(*) from sim.points_ledger) from before_counts), 'no award or ledger row changed');
  raise notice 'PASS: permanence: storage held while a permanent take is live or restorable and released with the last one; nothing kept beyond the policy (no member id or name, snapshots cleared on release, acceptances used once and removed after 24 hours)';
end $$;

-- 8. live_points alone: the state for the 50/50 explanation, nothing else.
do $$
declare r jsonb;
begin
  update ops.feature_switches set enabled = false where feature = 'reaction_permanence';
  update ops.feature_switches set enabled = true where feature = 'live_points';
  r := pg_temp.card('05', (select id from ids where k = 't2'));
  perform pg_temp.ok(r -> 'reaction' ->> 'original_state' = 'deleted_by_creator' and not (r -> 'reaction' ? 'permanent') and not (r ? 'permanence_offered')
                     and r -> 'reaction' ->> 'state' = 'removed', 'live_points alone: original_state only: ' || r::text);
  update ops.feature_switches set enabled = false where feature = 'live_points';
  perform pg_temp.ok(not (pg_temp.reaction('05', (select id from ids where k = 't2')) ? 'original_state'), 'both off: no original_state');
  raise notice 'PASS: permanence: with live_points alone the card carries original_state (the engine''s source) and nothing else new';
end $$;
\o /dev/null

rollback;
