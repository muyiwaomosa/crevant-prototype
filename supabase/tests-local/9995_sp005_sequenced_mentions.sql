-- TEST ONLY (throwaway databases). SP-PRODUCT-005 B3.5 (20270129800000): @mentions in the lines of text of sequenced
-- reactions.
--   1. Created off: the switch is off with no recorded change and app_features names it. Off, a member named only in a
--      line is not recorded (as before 20270129800000); the caption is recorded as before.
--   2. On: a member named in a line is recorded once for the reaction and alerted once in Notifications, also when
--      named in the caption and in several lines. Never the author, a member who blocks the author or whom the author
--      blocks, a member who is not visible, or a member who has not accepted privacy 1.4 or later.
--   3. At most 10 members per reaction across the caption and the lines, in the order named.
--   4. An edit of the caption keeps members named in the lines and does not alert them again; a member it adds is
--      recorded, a member it removes (named nowhere else) is removed.
--   5. Deletion: the author deleting the reaction releases its rows; a restore records the caption and the lines again,
--      dated when the reaction was written.
--   6. take_sequencing off records lines no more; with the switch turned off again, a new reaction's lines are not
--      read and a caption edit records the caption only (the behaviour before this migration).
--   7. Comments and ordinary posts read their own text only. Members cannot run the new functions; nothing earns.
--
--   01 founder  02 A author  03 O creator of the originals  04 B  05 C  06 D privacy 1.3-interim only  07 E blocks A
--   08 F blocked by A  09 G membership revoked  10 to 21 twelve more members (privacy 1.4-interim)
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-0000a99700' || n)::uuid $$;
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
  if cond is not true then raise exception 'FAIL: sp005 sequenced mentions: %', what; end if;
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
create function pg_temp.rq(rq text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-0000000997' || rq)::uuid $$;
grant execute on function pg_temp.rq(text) to authenticated, anon;
create function pg_temp.post(m text, body text, rq text) returns uuid language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_post(%L, %L::uuid))', body, pg_temp.rq(rq)));
  perform pg_temp.ok(pg_temp.err(r) is null, 'post by ' || m || ': ' || r::text);
  return (r #>> '{}')::uuid;
end $$;
-- A sequenced reaction by m on the original, with these lines of text (after the original, in order), then a clip of
-- m's own (a reaction is a video since 20270131970000). Dated a day earlier once published, so the takes here stay under
-- the 5 video posts a day.
create function pg_temp.take(m text, original uuid, caption text, lines text[], rq text) returns uuid language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_create_sequenced_reaction(%L::uuid, %L, %L::uuid, %L::jsonb))',
                                      original, caption, pg_temp.rq(rq),
                                      (select jsonb_agg(jsonb_build_object('placement', 'after', 'text', l) order by i) from unnest(lines) with ordinality x(l, i))
                                      || jsonb_build_array(jsonb_build_object('placement', 'after', 'upload_id', pg_temp.vclip(m)))));
  perform pg_temp.ok(pg_temp.err(r) is null, 'sequenced reaction by ' || m || ': ' || r::text);
  update social.posts set created_at = created_at - interval '1 day' where id = (r #>> '{}')::uuid and created_at > now() - interval '1 day';
  return (r #>> '{}')::uuid;
end $$;
create function pg_temp.edit(m text, p uuid, body text) returns void language plpgsql as $$
declare r jsonb;
begin
  r := pg_temp.q(m, pg_catalog.format('select to_jsonb(public.app_edit_post(%L::uuid, %L, null))', p, body));
  perform pg_temp.ok(pg_temp.err(r) is null, 'edit by ' || m || ': ' || r::text);
end $$;
create function pg_temp.named(kind text, item uuid) returns text[] language sql as $$
  select coalesce(array_agg(p.username order by p.username), '{}') from social.mentions m join public.profiles p on p.id = m.mentioned_id
  where m.item_kind = kind and m.item_id = item;
$$;
-- The mention alerts member m has in Notifications for post p.
create function pg_temp.alerts(m text, p uuid) returns bigint language sql as $$
  select count(*) from social.activity_items(pg_temp.u(m), null, 200) i where i.kind = 'mention' and i.post_id = p;
$$;
create function pg_temp.accept(m text, doc text, v text) returns void language sql as $$
  insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
  values (pg_temp.u(m), doc, v, 'sp5m-test', now(), 'in_app');
$$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, created_at)
select pg_temp.u(lpad(n::text, 2, '0')), 'sp5m-' || lpad(n::text, 2, '0') || '@example.test', now() - interval '60 days', '{}', now() - interval '60 days'
from generate_series(1, 21) n;
reset role;
update public.profiles set username = 'pkgs_' || right(id::text, 2), display_name = 'Sequenced ' || right(id::text, 2)
where id::text like '00000000-0000-4000-8000-0000a99700%';
update ops.member_launch_settings set founder_user_id = pg_temp.u('01') where id;
select ops.set_external_access('sp5m-test', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_policy_requirements('fan', null, null, null, null, 'sp5m test: none required');
select ops.set_policy_requirements('founder', null, null, null, null, 'sp5m test: none required');
select ops.grant_member_access(pg_temp.u('01'), 'founder', 'sp5m-test');
select ops.grant_member_access(pg_temp.u(lpad(n::text, 2, '0')), 'fan', 'sp5m-test') from generate_series(2, 21) n;
insert into ops.age_attestations (user_id, wording_version, source)
select pg_temp.u(lpad(n::text, 2, '0')), 'adult-v1', 'test' from generate_series(1, 21) n on conflict do nothing;
select pg_temp.accept(lpad(n::text, 2, '0'), 'privacy', '1.4-interim') from generate_series(1, 21) n where n <> 6;
select pg_temp.accept('06', 'privacy', '1.3-interim');
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('07'), pg_temp.u('02')), (pg_temp.u('02'), pg_temp.u('08'));
select ops.revoke_member_access(pg_temp.u('09'), 'sp5m-test', 'sp5m test: not visible');
update ops.feature_switches set enabled = true where feature in ('reactions', 'take_sequencing', 'mentions', 'activity_centre', 'conversations');

create temp table live_before as
  select (select count(*) from sim.loyalty_awards) awards, (select count(*) from sim.loyalty_ledger) ledger,
         (select count(*) from sim.points_ledger) points, (select count(*) from sim.shadow_ledger) shadow;
create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;

-- Video posts open (a take is a video since 20270131970000).
update ops.media_settings set video_storage_cap_bytes = 53687091200 where id;
update ops.feature_switches set enabled = true where feature = 'video_posts';

\o
do $$
declare o1 uuid; t0 uuid;
begin
  -- 1. Created off.
  perform pg_temp.ok(exists (select 1 from ops.feature_switches where feature = 'sequenced_mentions' and not enabled),
                     'sequenced_mentions is created off');
  perform pg_temp.ok(not exists (select 1 from ops.feature_switch_events where feature = 'sequenced_mentions'), 'no change is recorded by the migration');
  perform pg_temp.ok((pg_temp.q('04', 'select public.app_features()') ->> 'sequenced_mentions')::boolean = false, 'app_features names the switch, off');
  o1 := pg_temp.post('03', 'The first original', '01');
  insert into ids values ('o1', o1);
  t0 := pg_temp.take('02', o1, 'Caption for @pkgs_05', array['A line for @pkgs_04'], '02');
  insert into ids values ('t0', t0);
  perform pg_temp.ok(pg_temp.named('post', t0) = array['pkgs_05'], 'off: the caption is recorded and the line is not (as before): ' || pg_temp.named('post', t0)::text);
  perform pg_temp.ok(pg_temp.alerts('04', t0) = 0 and pg_temp.alerts('05', t0) = 1, 'off: only the member named in the caption is alerted');
  perform pg_temp.ok(ops.mention_text('post', t0, 'x') = 'x', 'off: a post''s mentions are read from its own text');
  raise notice 'PASS: sp005 sequenced mentions: created off, named in app_features; off, the lines are not read and the caption is recorded as before';
end $$;

do $$
declare o2 uuid; t1 uuid;
begin
  -- 2. On.
  update ops.feature_switches set enabled = true where feature = 'sequenced_mentions';
  o2 := pg_temp.post('03', 'The second original', '03');
  insert into ids values ('o2', o2);
  t1 := pg_temp.take('02', o2, 'Look @pkgs_04',
                     array['Also @pkgs_04 and @PKGS_05', '@pkgs_05 again, mail me at me@pkgs_10 (not a mention)',
                           'Not recorded: @pkgs_02 @pkgs_06 @pkgs_07 @pkgs_08 @pkgs_09 @nobody_here'], '04');
  insert into ids values ('t1', t1);
  perform pg_temp.ok(pg_temp.named('post', t1) = array['pkgs_04', 'pkgs_05'],
                     'members named in the caption and the lines are recorded once each, never the author, a blocker, a blocked member, a member not visible or one who has not accepted: '
                     || pg_temp.named('post', t1)::text);
  perform pg_temp.ok((select count(*) from social.mentions m where m.item_id = t1) = 2, 'one row per member however often named');
  perform pg_temp.ok(not exists (select 1 from social.mentions m where m.item_kind = 'comment' and m.item_id = t1), 'recorded as mentions of the reaction');
  perform pg_temp.ok(pg_temp.alerts('04', t1) = 1 and pg_temp.alerts('05', t1) = 1, 'each named member is alerted once');
  perform pg_temp.ok(pg_temp.alerts('06', t1) + pg_temp.alerts('07', t1) + pg_temp.alerts('08', t1) + pg_temp.alerts('09', t1) + pg_temp.alerts('02', t1) = 0,
                     'nobody refused is alerted');
  perform pg_temp.ok((select i.excerpt from social.activity_items(pg_temp.u('05'), null, 200) i where i.kind = 'mention' and i.post_id = t1) = 'Look @pkgs_04',
                     'the alert shows the reaction''s caption, as for any post');
  -- The member named only in a line, as in the app: their Notifications show the reaction.
  perform pg_temp.ok(exists (select 1 from jsonb_array_elements(pg_temp.q('05', 'select public.app_activity(null, 50)') -> 'items') e
                             where e ->> 'kind' = 'mention' and (e ->> 'post_id')::uuid = t1),
                     'app_activity shows the mention to the member named only in the lines');
  raise notice 'PASS: sp005 sequenced mentions: a line''s mentions are recorded and alerted once per member per reaction, with every eligibility rule';
end $$;

do $$
declare o3 uuid; t2 uuid; handles text;
begin
  -- 3. At most 10 across the caption and the lines, in the order named.
  o3 := pg_temp.post('03', 'The third original', '05');
  t2 := pg_temp.take('02', o3, 'Hi @pkgs_10 @pkgs_11',
                     array['@pkgs_12 @pkgs_13 @pkgs_14', '@pkgs_15 @pkgs_16 @pkgs_17', '@pkgs_18 @pkgs_19 @pkgs_20 @pkgs_21'], '06');
  perform pg_temp.ok(pg_temp.named('post', t2) = array['pkgs_10', 'pkgs_11', 'pkgs_12', 'pkgs_13', 'pkgs_14', 'pkgs_15', 'pkgs_16', 'pkgs_17', 'pkgs_18', 'pkgs_19'],
                     'at most 10 per reaction, the first named: ' || pg_temp.named('post', t2)::text);
  raise notice 'PASS: sp005 sequenced mentions: at most 10 members per reaction across the caption and the lines';
end $$;

do $$
declare t1 uuid := (select id from ids where k = 't1'); was timestamptz;
begin
  -- 4. Editing the caption.
  update social.mentions set created_at = now() - interval '1 hour' where item_id = t1;
  was := now() - interval '1 hour';
  perform pg_temp.edit('02', t1, 'A new caption, no names');
  perform pg_temp.ok(pg_temp.named('post', t1) = array['pkgs_04', 'pkgs_05'], 'members named in the lines stay when the caption no longer names them: ' || pg_temp.named('post', t1)::text);
  perform pg_temp.ok((select bool_and(m.created_at = was) from social.mentions m where m.item_id = t1), 'and are not alerted again');
  perform pg_temp.edit('02', t1, 'Now with @pkgs_10');
  perform pg_temp.ok(pg_temp.named('post', t1) = array['pkgs_04', 'pkgs_05', 'pkgs_10'], 'an edit that adds a member records them: ' || pg_temp.named('post', t1)::text);
  perform pg_temp.ok((select m.created_at > was from social.mentions m where m.item_id = t1 and m.mentioned_id = pg_temp.u('10')) and pg_temp.alerts('10', t1) = 1,
                     'and alerts them, once');
  perform pg_temp.ok((select count(*) from social.mentions m where m.item_id = t1 and m.created_at = was) = 2, 'the others keep their rows unchanged');
  perform pg_temp.edit('02', t1, 'No names again');
  perform pg_temp.ok(pg_temp.named('post', t1) = array['pkgs_04', 'pkgs_05'], 'an edit that removes a member named nowhere else removes them: ' || pg_temp.named('post', t1)::text);
  perform pg_temp.ok(pg_temp.alerts('10', t1) = 0, 'and their alert goes');
  raise notice 'PASS: sp005 sequenced mentions: caption edits keep the lines'' members without alerting them again, add and remove as B3.1';
end $$;

do $$
declare o4 uuid; t3 uuid; r jsonb;
begin
  -- 5. Deletion and restore.
  o4 := pg_temp.post('03', 'The fourth original', '07');
  t3 := pg_temp.take('02', o4, 'Deleting this', array['Bye @pkgs_04', 'and @pkgs_11'], '08');
  perform pg_temp.ok(pg_temp.named('post', t3) = array['pkgs_04', 'pkgs_11'], 'recorded before the delete');
  r := pg_temp.q('02', pg_catalog.format('select to_jsonb(public.app_delete_post(%L::uuid))', t3));
  perform pg_temp.ok(pg_temp.err(r) is null, 'the author deletes the reaction: ' || r::text);
  perform pg_temp.ok(pg_temp.named('post', t3) = '{}', 'a deleted reaction''s rows are released, lines included');
  perform pg_temp.ok(pg_temp.alerts('04', t3) + pg_temp.alerts('11', t3) = 0, 'and nobody is alerted');
  update social.posts set created_at = now() - interval '2 hours' where id = t3;
  update social.posts set deleted_at = null, hidden_at = null where id = t3;
  perform pg_temp.ok(pg_temp.named('post', t3) = array['pkgs_04', 'pkgs_11'], 'a restored reaction is recorded again from its caption and lines: ' || pg_temp.named('post', t3)::text);
  perform pg_temp.ok((select bool_and(m.created_at = s.created_at) from social.mentions m join social.posts s on s.id = m.item_id where m.item_id = t3),
                     'dated when the reaction was written, so the restore alerts no one anew');
  raise notice 'PASS: sp005 sequenced mentions: deletion releases the lines'' mentions and a restore records them again, as for any post';
end $$;

do $$
declare o5 uuid; o6 uuid; t4 uuid; t5 uuid; t1 uuid := (select id from ids where k = 't1');
begin
  -- 6. Off again.
  update ops.feature_switches set enabled = false where feature = 'take_sequencing';
  perform pg_temp.ok(ops.mention_text('post', t1, 'x') = 'x', 'with take_sequencing off the lines are not read');
  update ops.feature_switches set enabled = true where feature = 'take_sequencing';
  update ops.feature_switches set enabled = false where feature = 'sequenced_mentions';
  o5 := pg_temp.post('03', 'The fifth original', '09');
  t4 := pg_temp.take('02', o5, 'Off again for @pkgs_12', array['Line for @pkgs_13'], '10');
  perform pg_temp.ok(pg_temp.named('post', t4) = array['pkgs_12'], 'switched off: a new reaction''s lines are not read: ' || pg_temp.named('post', t4)::text);
  perform pg_temp.edit('02', t1, 'Edited while off @pkgs_14');
  perform pg_temp.ok(pg_temp.named('post', t1) = array['pkgs_14'], 'switched off: a caption edit records the caption only, as before: ' || pg_temp.named('post', t1)::text);
  -- Turned on again: recorded at the next edit, never backfilled on its own.
  update ops.feature_switches set enabled = true where feature = 'sequenced_mentions';
  perform pg_temp.ok(pg_temp.named('post', t4) = array['pkgs_12'], 'turning the switch on records nothing by itself');
  perform pg_temp.edit('02', t4, 'Edited while on @pkgs_12');
  perform pg_temp.ok(pg_temp.named('post', t4) = array['pkgs_12', 'pkgs_13'], 'the next edit records the lines: ' || pg_temp.named('post', t4)::text);
  -- A sequenced reaction of clips only is untouched by the trigger (no lines): checked by the caption alone.
  o6 := pg_temp.post('03', 'The sixth original', '11');
  t5 := pg_temp.take('02', o6, 'Just @pkgs_15', array['No names here'], '12');
  perform pg_temp.ok(pg_temp.named('post', t5) = array['pkgs_15'], 'lines without names add nobody');
  raise notice 'PASS: sp005 sequenced mentions: off, a reaction''s lines are not read (the behaviour before), and nothing is backfilled';
end $$;

do $$
declare o1 uuid := (select id from ids where k = 'o1'); r jsonb; c uuid; p uuid;
begin
  -- 7. Nothing above earned (checked before the comment below, which may earn as comments always have).
  perform pg_temp.ok((select awards = (select count(*) from sim.loyalty_awards) and ledger = (select count(*) from sim.loyalty_ledger)
                             and points = (select count(*) from sim.points_ledger) and shadow = (select count(*) from sim.shadow_ledger) from live_before),
                     'the sequenced reactions, their recorded mentions, edits, deletion and restore changed no award, ledger, points or shadow entry');
  -- Comments and ordinary posts.
  r := pg_temp.q('04', pg_catalog.format('select to_jsonb(public.app_add_conversation_comment(%L::uuid, %L, %L::uuid, null))', o1, 'Comment for @pkgs_05', pg_temp.rq('13')));
  perform pg_temp.ok(pg_temp.err(r) is null, 'a comment: ' || r::text);
  c := (select id from social.comments where post_id = o1 and author_id = pg_temp.u('04') order by created_at desc limit 1);
  perform pg_temp.ok(pg_temp.named('comment', c) = array['pkgs_05'] and ops.mention_text('comment', c, 'y') = 'y', 'comments read their own text');
  p := pg_temp.post('04', 'Ordinary post for @pkgs_05', '14');
  perform pg_temp.ok(pg_temp.named('post', p) = array['pkgs_05'] and ops.mention_text('post', p, 'z') = 'z', 'an ordinary post reads its own text');
  perform pg_temp.ok(not has_function_privilege('authenticated', 'ops.mention_text(text, uuid, text)', 'execute')
                     and not has_function_privilege('anon', 'ops.mention_text(text, uuid, text)', 'execute')
                     and not has_function_privilege('authenticated', 'ops.mentions_from_take_segment()', 'execute')
                     and not has_function_privilege('authenticated', 'ops.record_mentions(text, uuid, uuid, text)', 'execute'),
                     'members and visitors cannot run the recording functions');
  perform pg_temp.ok(pg_temp.err(pg_temp.q('04', 'select to_jsonb(count(*)) from social.mentions')) is not null, 'members cannot read the table');
  perform pg_temp.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                 where n.nspname = 'ops' and p.proname in ('mention_text', 'mentions_from_take_segment', 'record_mentions')
                                   and p.prosrc ~* '(sim\.|ledger|points|award|shadow)'),
                     'no recording function touches points, awards or ledgers');
  raise notice 'PASS: sp005 sequenced mentions: comments and ordinary posts unchanged, closed to members, nothing earns';
end $$;
\o /dev/null

rollback;
