-- STAGING ONLY. SP-PRODUCT-003 v3.1 Packages B to F together (20270127000000 to 20270127400000), in ONE transaction
-- that is ALWAYS ROLLED BACK. Run by scripts/db/staging-acceptance.sh (manifest scripts/db/staging-acceptance/MANIFEST;
-- workflow "Staging acceptance", suite sql), or by hand:
--   STAGING_FOUNDER_ACCOUNT_ID=... psql "$STAGING_DB_URL" -X -f scripts/db/staging-acceptance/sp-product-003-bf.sql
-- Ends with one line: SP-PRODUCT-003 B-F ACCEPTANCE: PASS, or an error naming the rows that failed.
--
-- One story on the real staging database, as three test members: Ana (a creator), Ben (a reader) and Cy (another
-- member), and the staging founder.
--   off      With all five switches off (as they are left), every new function answers not_available, app_features says
--            off, members reach no new table, and the old comment and like functions still work.
--   C        reactions on: Ben adds his take on Ana's post; it embeds and attributes her original; one take per member
--            per original; Ana's "nobody" setting refuses Cy; the Takes list.
--   D        conversations on: Cy comments, Ben replies in the thread, Ana pins Cy's comment; who follows, unread
--            replies, the conversations list, reading clears unread.
--   E        activity_centre on: Ana's bell and Notifications list the like, comment, reply, take and follow; opening
--            clears new; Ben's own history.
--   B        shadow_engine on: Ben's reads of Ana's posts in two weeks and Cy's read of Ben's take, run by the founder:
--            New 4 then Growing 6, the creator 100%, the take shared 50/50 with Ana, reconciliation passes, a second run
--            adds nothing, and the live loyalty ledger and points are untouched.
--   F        pilot_split on: Ben's and Ana's pilot views add up to the shadow ledger; Ben with Ana is Growing; Ana's
--            points per post include her share of Ben's take; readers by level are counts; milestones are recognition
--            only; no money anywhere; reading wrote nothing.
--   together All five on at once, then all off again: everything made stays, the new functions answer not_available.
--   live     Every real member's live economy (loyalty ledger, points ledger, awards) holds exactly what it held before;
--            the shadow runs and pilot views write nothing live at all. The test members hold only the three test reads
--            this script records for the shadow engine and the ordinary points their likes, comments and follows earn
--            under the existing rules (all inside this transaction only).
--   gate     The launch gate is as it began; every membership given here is a marked acceptance tester.
--
-- Nothing is kept. The switches are changed, and every account, post, comment, take, award and shadow entry is made,
-- only inside this transaction; all of it disappears at its end and no other session ever sees any of it. The
-- founder's shadow run also reads (and, inside this transaction only, prices) live awards already on staging: none of
-- that is kept either. The accounts are made by scripts/db/staging-acceptance/accounts-lib.sql
-- (@staging-acceptance.invalid addresses, marked as test data, 'tester' members only, never able to sign in), with
-- the launch gate opened and closed again inside this transaction, as sp-act-001.sql does.
--
-- Refuses, changing nothing: member Production (env_identity.marker), a database whose launch founder is not
-- STAGING_FOUNDER_ACCOUNT_ID (the staging founder, a staging environment secret), a database without the five
-- migrations, and a connection that is not the database owner.
\set ON_ERROR_STOP on
\pset footer off
\pset null '-'
-- The helpers are included inside this transaction, not as a transaction of their own.
\set embedded 1
\getenv sa_founder STAGING_FOUNDER_ACCOUNT_ID
\if :{?sa_founder}
\else
  \set sa_founder ''
\endif

begin;
set local lock_timeout = '10s';
set local statement_timeout = '600s';
select set_config('sa.founder', lower(btrim(:'sa_founder')), true) <> '' as founder_given,
       set_config('sa.salt', gen_random_uuid()::text, true) is not null as run_salt;

-- 0. Where we are. Nothing has been changed yet.
do $$
declare
  v_founder text := current_setting('sa.founder');
  f text;
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); the B to F acceptance runs on staging only';
  end if;
  if v_founder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id = v_founder::uuid) then
    raise exception 'refused: this database''s launch founder is not the staging founder account (STAGING_FOUNDER_ACCOUNT_ID); the B to F acceptance runs on staging only';
  end if;
  foreach f in array array['public.app_founder_shadow_run()', 'public.app_create_reaction(uuid, text, uuid, uuid, text)',
                           'public.app_conversation(uuid)', 'public.app_activity_summary()', 'public.app_my_pilot_split()'] loop
    if pg_catalog.to_regprocedure(f) is null then
      raise exception 'refused: % is missing: the five SP-PRODUCT-003 migrations (20270127000000 to 20270127400000) are not all applied here', f;
    end if;
  end loop;
  if (select count(*) from ops.feature_switches
      where feature in ('shadow_engine', 'reactions', 'conversations', 'activity_centre', 'pilot_split')) <> 5 then
    raise exception 'refused: the five Package B to F switches are not all on staging';
  end if;
  if not pg_catalog.has_function_privilege('ops.set_external_access(text, boolean, text)', 'execute')
     or not pg_catalog.has_function_privilege('sim.shadow_reconcile()', 'execute') then
    raise exception 'refused: the connection is not the database owner';
  end if;
end $$;
-- The launch gate and the five switches as they are now (the switches are only reported: everything below is undone).
select set_config('sa.gate_open', (select s.external_access_approved::text from ops.member_launch_settings s where s.id), true) as gate_open_at_start;
select feature, enabled as on_at_start from ops.feature_switches
where feature in ('shadow_engine', 'reactions', 'conversations', 'activity_centre', 'pilot_split') order by feature;

\ir accounts-lib.sql

create temporary table sa_result (n serial, row_id text, criterion text, pass boolean, evidence text) on commit drop;
create function pg_temp.sa_row(p_row text, p_criterion text, p_pass boolean, p_evidence text) returns void language sql as $$
  insert into sa_result (row_id, criterion, pass, evidence) values (p_row, p_criterion, coalesce(p_pass, false), left(coalesce(p_evidence, '-'), 500)) $$;
create temporary table sa_people (k text primary key, id uuid not null, username text not null) on commit drop;
create function pg_temp.sa_p(p_k text) returns uuid language sql stable as $$ select id from sa_people where k = p_k $$;
create function pg_temp.sa_u(p_k text) returns text language sql stable as $$ select username from sa_people where k = p_k $$;
create temporary table sa_ids (k text primary key, id uuid) on commit drop;
create function pg_temp.sa_i(p_k text) returns uuid language sql stable as $$ select id from sa_ids where k = p_k $$;
create function pg_temp.sa_err(r jsonb) returns text language sql immutable as $$ select case when jsonb_typeof(r) = 'object' then r ->> 'error' end $$;
-- v8.3 (20270131970000): reactions are videos. A take through the member's own function; where that function refuses a
-- written take (reaction_video_required), the take is written as a stored written take would be (test data, this
-- transaction only), and sa.v83_refused records that the refusal was seen.
create function pg_temp.sa_take(p_member uuid, p_original uuid, p_body text, p_rq uuid default gen_random_uuid()) returns jsonb language plpgsql as $$
declare r jsonb; v uuid;
begin
  r := pg_temp.sa_try(p_member, pg_catalog.format('select public.app_create_reaction(%L::uuid, %L, %L::uuid)', p_original, p_body, p_rq));
  if jsonb_typeof(r) is distinct from 'object' or r ->> 'error' is distinct from 'reaction_video_required' then
    return r;
  end if;
  perform set_config('sa.v83_refused', 'yes', true);
  insert into social.posts (author_id, body, client_request_id) values (p_member, p_body, p_rq) returning id into v;
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id)
  select v, p_member, s.id, s.author_id from social.posts s where s.id = p_original;
  return to_jsonb(v);
end $$;
-- Whether 20270131970000 (reactions are videos) is applied here.
create function pg_temp.sa_v83() returns boolean language sql stable as $$
  select position('reaction_video_required' in (select prosrc from pg_proc where oid = 'public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure)) > 0 $$;
-- The five switches, inside this transaction only.
create function pg_temp.sa_switch(p_on boolean, p_features text[]) returns void language sql as $$
  update ops.feature_switches set enabled = p_on where feature = any (p_features) $$;
-- What the live economy holds for every real member (the three test members' own ordinary points apart: liking,
-- commenting and following earn under the existing rules, exactly as before).
create function pg_temp.sa_live() returns jsonb language sql stable as $$
  select pg_catalog.jsonb_build_object(
    'loyalty_ledger', (select count(*) from sim.loyalty_ledger l where not exists (select 1 from sa_people p where p.id = l.member_id)),
    'loyalty_points', (select coalesce(sum(points), 0) from sim.loyalty_ledger l where not exists (select 1 from sa_people p where p.id = l.member_id)),
    'points_ledger', (select count(*) from sim.points_ledger l where not exists (select 1 from sa_people p where p.id = l.member_id)),
    'points', (select coalesce(sum(points), 0) from sim.points_ledger l where not exists (select 1 from sa_people p where p.id = l.member_id)),
    'awards', (select count(*) from sim.loyalty_awards a where not exists (select 1 from sa_people p where p.id = a.member_id))) $$;
-- Everything in the live economy, the test members included (around the shadow run and the pilot views).
create function pg_temp.sa_live_all() returns jsonb language sql stable as $$
  select pg_catalog.jsonb_build_array((select count(*) from sim.loyalty_ledger), (select coalesce(sum(points), 0) from sim.loyalty_ledger),
                                      (select count(*) from sim.points_ledger), (select coalesce(sum(points), 0) from sim.points_ledger),
                                      (select count(*) from sim.loyalty_awards)) $$;
create temporary table sa_live_before on commit drop as select pg_temp.sa_live() as live;

-- 1. The test accounts (inside this transaction only): Ana, Ben and Cy, tester members who can never sign in.
do $$
declare
  s text := current_setting('sa.salt');
  tag text := left(replace(current_setting('sa.salt'), '-', ''), 8);
  p record;
begin
  perform pg_temp.sa_gate(true);
  for p in select * from (values ('ana', 'Acceptance Ana'), ('ben', 'Acceptance Ben'), ('cy', 'Acceptance Cy')) x(k, display) loop
    insert into sa_people values (p.k, pg_temp.sa_account(pg_temp.sa_id(s, 'bf-' || p.k), 'sa-' || tag || '-bf-' || p.k || '@staging-acceptance.invalid',
                                                         p.display, 'sa_' || tag || '_' || p.k, false, true, true, null),
                                  'sa_' || tag || '_' || p.k);
  end loop;
  perform pg_temp.sa_gate(false);
  if (select count(*) from ops.member_access a join sa_people x on x.id = a.user_id where a.status = 'active' and a.cohort = 'tester') <> 3 then
    raise exception 'the three acceptance members are not all active testers';
  end if;
  -- Ana's two posts, through her own function.
  insert into sa_ids values
    ('a1', pg_temp.sa_post(pg_temp.sa_p('ana'), 'Ana''s first post for the B to F acceptance (test data).')),
    ('a2', pg_temp.sa_post(pg_temp.sa_p('ana'), 'Ana''s second post for the B to F acceptance (test data).'));
  -- Ben and Cy follow Ana.
  perform pg_temp.sa_get(pg_temp.sa_p(k), pg_catalog.format('select public.app_follow(%L, %L)', pg_temp.sa_p('ana'), 'search')) from unnest(array['ben', 'cy']) k;
end $$;

-- off: all five switches off.
select pg_temp.sa_switch(false, array['shadow_engine', 'reactions', 'conversations', 'activity_centre', 'pilot_split']);
do $$
declare
  ben uuid := pg_temp.sa_p('ben');
  a1 uuid := pg_temp.sa_i('a1');
  feats jsonb := pg_temp.sa_get(ben, 'select public.app_features()');
  errs text[];
  r jsonb;
begin
  errs := array[
    pg_temp.sa_err(pg_temp.sa_try(ben, pg_catalog.format('select public.app_create_reaction(%L::uuid, %L, gen_random_uuid())', a1, 'A take while off'))),
    pg_temp.sa_err(pg_temp.sa_try(ben, pg_catalog.format('select public.app_add_conversation_comment(%L::uuid, %L, gen_random_uuid(), null)', a1, 'A reply while off'))),
    pg_temp.sa_err(pg_temp.sa_try(ben, 'select public.app_activity()')),
    pg_temp.sa_err(pg_temp.sa_try(ben, 'select public.app_activity_summary()')),
    pg_temp.sa_err(pg_temp.sa_try(ben, 'select public.app_my_pilot_split()')),
    pg_temp.sa_err(pg_temp.sa_try(pg_catalog.current_setting('sa.founder')::uuid, 'select public.app_founder_shadow_run()'))];
  perform pg_temp.sa_row('off', 'with all five switches off: app_features says off, and every new function answers not_available',
    feats ->> 'shadow_engine' is distinct from 'true' and feats ->> 'reactions' = 'false' and feats ->> 'conversations' = 'false'
      and feats ->> 'activity_centre' = 'false' and feats ->> 'pilot_split' = 'false'
      and errs = array['not_available', 'not_available', 'not_available', 'not_available', 'not_available', 'not_available'],
    pg_catalog.format('features %s; answers %s', feats - array(select k from jsonb_object_keys(feats) k
                                                              where k not in ('shadow_engine', 'reactions', 'conversations', 'activity_centre', 'pilot_split')), errs));
  r := pg_temp.sa_try(ben, pg_catalog.format('select public.app_add_comment(%L::uuid, %L, gen_random_uuid())', a1, 'An ordinary comment while everything is off (test data).'));
  insert into sa_ids values ('old_comment', case when pg_temp.sa_err(r) is null then (r #>> '{}')::uuid end);
  perform pg_temp.sa_row('off', 'with everything off, the existing comment and like functions work as before',
    pg_temp.sa_err(r) is null and pg_temp.sa_err(pg_temp.sa_try(ben, pg_catalog.format('select public.app_like(%L::uuid)', a1))) is null,
    'comment ' || r::text);
  perform pg_temp.sa_row('off', 'members reach no new table or shadow helper (reactions, conversations, activity, shadow ledger and balance)',
    pg_temp.sa_err(pg_temp.sa_try(ben, 'select count(*) from social.reactions')) is not null
      and pg_temp.sa_err(pg_temp.sa_try(ben, 'select count(*) from social.comment_replies')) is not null
      and pg_temp.sa_err(pg_temp.sa_try(ben, 'select count(*) from social.activity_seen')) is not null
      and pg_temp.sa_err(pg_temp.sa_try(ben, 'select count(*) from sim.shadow_ledger')) is not null
      and pg_temp.sa_err(pg_temp.sa_try(ben, 'select sim.shadow_balance(auth.uid())')) is not null,
    '-');
end $$;

-- C: reactions on.
select pg_temp.sa_switch(true, array['reactions']);
do $$
declare
  ana uuid := pg_temp.sa_p('ana'); ben uuid := pg_temp.sa_p('ben'); cy uuid := pg_temp.sa_p('cy');
  a1 uuid := pg_temp.sa_i('a1'); a2 uuid := pg_temp.sa_i('a2');
  rq uuid := gen_random_uuid();
  r jsonb; t1 uuid; card jsonb;
begin
  r := pg_temp.sa_take(ben, a1, 'Ben''s take on Ana''s post (test data).', rq);
  perform pg_temp.sa_row('C', 'since 20270131970000 a new written take is refused with reaction_video_required (Ben''s take is then a stored written take); before it, it publishes',
    (current_setting('sa.v83_refused', true) = 'yes') = pg_temp.sa_v83(), coalesce(current_setting('sa.v83_refused', true), 'no'));
  t1 := case when pg_temp.sa_err(r) is null then (r #>> '{}')::uuid end;
  insert into sa_ids values ('t1', t1);
  card := pg_temp.sa_try(cy, pg_catalog.format('select public.app_post_reactions(array[%L::uuid, %L::uuid])', a1, t1));
  perform pg_temp.sa_row('C', 'Ben adds a take: his own post, with Ana''s original embedded and attributed to her',
    t1 is not null
      and exists (select 1 from social.posts p where p.id = t1 and p.author_id = ben)
      and card -> t1::text -> 'reaction' ->> 'state' = 'available'
      and card -> t1::text -> 'reaction' -> 'original_creator' ->> 'username' = pg_temp.sa_u('ana')
      and (card -> a1::text ->> 'takes')::integer = 1,
    'take ' || r::text || '; cards ' || coalesce(card::text, '-'));
  perform pg_temp.sa_row('C', 'the same request returns the same take; a second take on the same post and a take on one''s own post are refused',
    pg_temp.sa_try(ben, pg_catalog.format('select public.app_create_reaction(%L::uuid, %L, %L::uuid)', a1, 'Ben''s take on Ana''s post (test data).', rq)) #>> '{}' = t1::text
      and pg_temp.sa_err(pg_temp.sa_try(ben, pg_catalog.format('select public.app_create_reaction(%L::uuid, %L, gen_random_uuid())', a1, 'Again'))) = 'already_reacted'
      and pg_temp.sa_err(pg_temp.sa_try(ana, pg_catalog.format('select public.app_create_reaction(%L::uuid, %L, gen_random_uuid())', a1, 'Own'))) = 'cannot_react_own',
    '-');
  perform pg_temp.sa_try(ana, 'select public.app_set_reaction_setting(''nobody'')');
  r := pg_temp.sa_try(cy, pg_catalog.format('select public.app_create_reaction(%L::uuid, %L, gen_random_uuid())', a2, 'Cy tries'));
  perform pg_temp.sa_try(ana, 'select public.app_set_reaction_setting(''followers'')');
  perform pg_temp.sa_row('C', 'Ana''s setting "nobody" refuses a new take; the take already made stays; the Takes list shows Ben''s',
    pg_temp.sa_err(r) = 'reactions_not_allowed' and exists (select 1 from social.reactions x where x.post_id = t1)
      and pg_temp.sa_try(cy, pg_catalog.format('select jsonb_agg(t.id) from public.app_post_takes(%L::uuid) t', a1)) = pg_catalog.jsonb_build_array(t1),
    'Cy: ' || r::text);
  perform pg_temp.sa_row('C', 'the take is linked once for the pilot simulation, with Ana as the original creator',
    (select count(*) from sim.shadow_reaction_links l where l.reaction_post_id = t1 and l.original_post_id = a1 and l.original_creator_id = ana) = 1, '-');
end $$;

-- D: conversations on.
select pg_temp.sa_switch(true, array['conversations']);
do $$
declare
  ana uuid := pg_temp.sa_p('ana'); ben uuid := pg_temp.sa_p('ben'); cy uuid := pg_temp.sa_p('cy');
  a1 uuid := pg_temp.sa_i('a1');
  r jsonb; c1 uuid; r1 uuid; conv jsonb; e jsonb;
begin
  -- One transaction has one clock: Ana's post and its comments so far are set an hour back, so later ones are unread.
  update social.posts set created_at = now() - interval '1 hour' where id = a1;
  update social.comments set created_at = now() - interval '50 minutes' where post_id = a1;
  r := pg_temp.sa_try(cy, pg_catalog.format('select public.app_add_conversation_comment(%L::uuid, %L, gen_random_uuid(), null)', a1, 'Cy starts a thread (test data).'));
  c1 := case when pg_temp.sa_err(r) is null then (r #>> '{}')::uuid end;
  update social.comments set created_at = now() - interval '40 minutes' where id = c1;
  update social.conversation_reads set read_at = now() - interval '40 minutes' where post_id = a1;
  r := pg_temp.sa_try(ben, pg_catalog.format('select public.app_add_conversation_comment(%L::uuid, %L, gen_random_uuid(), %L::uuid)', a1, 'Ben replies to Cy (test data).', c1));
  r1 := case when pg_temp.sa_err(r) is null then (r #>> '{}')::uuid end;
  insert into sa_ids values ('c1', c1), ('r1', r1);
  conv := pg_temp.sa_try(ana, pg_catalog.format('select public.app_conversation(%L::uuid)', a1));
  select x into e from jsonb_array_elements(conv -> 'comments') x where x ->> 'id' = r1::text;
  perform pg_temp.sa_row('D', 'Cy starts a thread and Ben replies to it: the reply keeps its parent and names who it answers',
    c1 is not null and r1 is not null and conv ->> 'enabled' = 'true'
      and e ->> 'parent_id' = c1::text and e -> 'reply_to' ->> 'username' = pg_temp.sa_u('cy'),
    'reply ' || coalesce(e::text, r::text));
  perform pg_temp.sa_row('D', 'Ana (the creator) follows her conversation and sees Cy''s and Ben''s comments as unread; it is in her conversations list',
    conv ->> 'state' = 'following' and (conv ->> 'unread')::integer >= 2
      and exists (select 1 from jsonb_array_elements(pg_temp.sa_try(ana, 'select public.app_my_conversations()')) x where x ->> 'post_id' = a1::text),
    pg_catalog.format('state %s, unread %s', conv ->> 'state', conv ->> 'unread'));
  perform pg_temp.sa_row('D', 'only Ana pins; her pin shows; reading clears her unread replies',
    pg_temp.sa_err(pg_temp.sa_try(ben, pg_catalog.format('select public.app_pin_comment(%L::uuid, true)', c1))) = 'not_allowed'
      and pg_temp.sa_err(pg_temp.sa_try(ana, pg_catalog.format('select public.app_pin_comment(%L::uuid, true)', c1))) is null
      and pg_temp.sa_try(cy, pg_catalog.format('select public.app_conversation(%L::uuid)', a1)) ->> 'pinned_id' = c1::text
      and pg_temp.sa_err(pg_temp.sa_try(ana, pg_catalog.format('select public.app_mark_conversation_read(%L::uuid)', a1))) is null
      and (pg_temp.sa_try(ana, pg_catalog.format('select public.app_conversation(%L::uuid)', a1)) ->> 'unread')::integer = 0,
    '-');
end $$;

-- E: activity_centre on.
select pg_temp.sa_switch(true, array['activity_centre']);
do $$
declare
  ana uuid := pg_temp.sa_p('ana'); ben uuid := pg_temp.sa_p('ben');
  r jsonb; n jsonb; kinds text[]; mine text[];
begin
  r := pg_temp.sa_try(ana, 'select public.app_activity()');
  kinds := array(select distinct e ->> 'kind' from jsonb_array_elements(r -> 'items') e order by 1);
  n := pg_temp.sa_try(ana, 'select public.app_activity_summary()');
  perform pg_temp.sa_row('E', 'Ana''s Notifications list the like, the comments, the take and the follows, all new; the bell counts them',
    pg_temp.sa_err(r) is null and kinds @> array['comment', 'follow', 'like', 'take']
      and (n ->> 'new')::integer = jsonb_array_length(r -> 'items') and (n ->> 'new')::integer > 0
      -- 20270127500000: each thing once (a comment on her own post is not also an unread reply).
      and (n ->> 'unread_replies')::integer = 0
      and not exists (select 1 from jsonb_array_elements(r -> 'items') e where e -> 'actor' ->> 'id' = ana::text),
    pg_catalog.format('kinds %s; bell %s', kinds, n));
  perform pg_temp.sa_row('E', 'Cy, whose thread Ben answered, is told of the reply',
    exists (select 1 from jsonb_array_elements(pg_temp.sa_try(pg_temp.sa_p('cy'), 'select public.app_activity()') -> 'items') e
            where e ->> 'kind' = 'reply' and e -> 'actor' ->> 'username' = pg_temp.sa_u('ben')),
    '-');
  perform pg_temp.sa_row('E', 'opening Notifications clears the whole bell (new and unread replies)',
    pg_temp.sa_err(pg_temp.sa_try(ana, 'select public.app_mark_activity_seen()')) is null
      and (pg_temp.sa_try(ana, 'select public.app_activity_summary()') ->> 'new')::integer = 0
      and (pg_temp.sa_try(ana, 'select public.app_activity_summary()') ->> 'unread_replies')::integer = 0,
    pg_temp.sa_try(ana, 'select public.app_activity_summary()')::text);
  mine := array(select distinct e ->> 'kind' from jsonb_array_elements(pg_temp.sa_try(ben, 'select public.app_my_activity()')) e order by 1);
  perform pg_temp.sa_row('E', 'Ben''s own history (My Activity) lists his comment, like and take', mine @> array['comment', 'like', 'take'], 'kinds ' || mine::text);
end $$;

-- B: shadow_engine on. Three test reads recorded as the live engine records them (inside this transaction only):
-- Ben reads Ana's posts in two consecutive weeks, and Cy reads Ben's take in the later week.
select pg_temp.sa_switch(true, array['shadow_engine']);
do $$
declare
  ana uuid := pg_temp.sa_p('ana'); ben uuid := pg_temp.sa_p('ben'); cy uuid := pg_temp.sa_p('cy');
  founder uuid := current_setting('sa.founder')::uuid;
  c sim.shadow_configs;
  w integer;
  r jsonb; r2 jsonb; rep jsonb; live0 jsonb;
  ben_views numeric[]; ana_creator numeric; ana_share numeric; ben_creator numeric;
begin
  select * into c from sim.shadow_configs where status = 'active';
  w := pg_catalog.floor(extract(epoch from (now() - c.week_anchor)) / 604800)::integer;
  if w < 2 then
    perform pg_temp.sa_row('B', 'the shadow week anchor is at least two weeks old (needed to test a level rise)', false, 'anchor ' || c.week_anchor::text);
    return;
  end if;
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, creator_id, qualified_at, outcome, base_points, config_version, integrity_class)
  select x.m, x.p, x.p, x.cr, c.week_anchor + pg_catalog.make_interval(days => x.wk * 7 + 1), 'issued', 4,
         (select version from sim.loyalty_configs order by created_at desc limit 1), 'legitimate_high_volume'
  from (values (ben, pg_temp.sa_i('a1'), ana, w - 2), (ben, pg_temp.sa_i('a2'), ana, w - 1), (cy, pg_temp.sa_i('t1'), ben, w - 1)) x(m, p, cr, wk);

  live0 := pg_temp.sa_live_all();
  r := pg_temp.sa_try(founder, 'select public.app_founder_shadow_run()');
  perform pg_temp.sa_row('B', 'members cannot run the engine or read the report; the founder runs it', pg_temp.sa_err(r) is null
      and pg_temp.sa_err(pg_temp.sa_try(ben, 'select public.app_founder_shadow_run()')) is not null
      and pg_temp.sa_err(pg_temp.sa_try(ben, 'select public.app_founder_shadow_report()')) is not null, 'run ' || r::text);
  ben_views := array(select l.points from sim.shadow_ledger l where l.member_id = ben and l.kind = 'view' order by l.week);
  select coalesce(sum(l.points) filter (where l.kind = 'creator'), 0), coalesce(sum(l.points) filter (where l.kind = 'reaction_original'), 0)
    into ana_creator, ana_share from sim.shadow_ledger l where l.member_id = ana;
  select coalesce(sum(l.points), 0) into ben_creator from sim.shadow_ledger l where l.member_id = ben and l.kind = 'creator';
  perform pg_temp.sa_row('B', 'progressive points: Ben earns New then Growing on Ana (4, then 6); Ana as creator earns 100% of it',
    ben_views = array[c.level_points[1], c.level_points[2]] and ana_creator = c.level_points[1] + c.level_points[2],
    pg_catalog.format('Ben views %s; Ana creator %s', ben_views, ana_creator));
  perform pg_temp.sa_row('B', 'Cy''s read of Ben''s take is shared 50/50 between Ben (the take) and Ana (the original)',
    ana_share = pg_catalog.round(c.level_points[1] * c.creator_share * c.reaction_original_share, 1)
      and ben_creator = pg_catalog.round(c.level_points[1] * c.creator_share, 1) - ana_share,
    pg_catalog.format('Ben %s; Ana %s', ben_creator, ana_share));
  r2 := pg_temp.sa_try(founder, 'select public.app_founder_shadow_run()');
  rep := pg_temp.sa_try(founder, 'select public.app_founder_shadow_report()');
  perform pg_temp.sa_row('B', 'a second run adds nothing; the founder''s report reconciles',
    (r2 ->> 'views')::integer = 0 and (rep -> 'reconciliation' ->> 'ok')::boolean,
    'second run ' || r2::text || '; reconciliation ' || coalesce((rep -> 'reconciliation')::text, rep::text));
  perform pg_temp.sa_row('B', 'the shadow runs and the report wrote nothing live (loyalty ledger, points ledger, awards), test members included',
    pg_temp.sa_live_all() = live0, 'before ' || live0::text || '; after ' || pg_temp.sa_live_all()::text);
end $$;

-- F: pilot_split on.
select pg_temp.sa_switch(true, array['pilot_split']);
do $$
declare
  ana uuid := pg_temp.sa_p('ana'); ben uuid := pg_temp.sa_p('ben');
  before jsonb;
  b jsonb; a jsonb; rel jsonb; lifetime numeric; levels numeric[];
begin
  before := pg_catalog.jsonb_build_array((select count(*) from sim.shadow_ledger), (select count(*) from sim.shadow_pairs),
                                         (select count(*) from sim.shadow_qualifications), pg_temp.sa_live_all());
  levels := (select level_points from sim.shadow_configs where status = 'active');
  b := pg_temp.sa_try(ben, 'select public.app_my_pilot_split()');
  lifetime := (select coalesce(sum(points), 0) from sim.shadow_ledger where member_id = ben and kind <> 'redemption');
  rel := (select e from jsonb_array_elements(b -> 'relationships') e where e #>> '{creator,username}' = pg_temp.sa_u('ana'));
  perform pg_temp.sa_row('F', 'Ben''s pilot view: lifetime and available points are his shadow ledger''s; progress toward 2,500; the six checks',
    pg_temp.sa_err(b) is null and (b #>> '{points,lifetime}')::numeric = lifetime and (b #>> '{points,available}')::numeric = lifetime
      and (b #>> '{progress,target}')::integer = 2500 and (b #>> '{progress,remaining}')::numeric = 2500 - lifetime
      and (select count(*) from jsonb_object_keys(b #> '{qualification,checks}')) = 6,
    'points ' || coalesce((b -> 'points')::text, b::text));
  perform pg_temp.sa_row('F', 'Ben with Ana is Growing (2 weeks), with the next level and its points per read',
    rel ->> 'level_name' = 'Growing' and (rel ->> 'points_per_read')::numeric = levels[2] and rel ->> 'next_level_name' = 'Regular',
    coalesce(rel::text, 'no relationship with Ana'));
  a := pg_temp.sa_try(ana, 'select public.app_my_pilot_split()');
  perform pg_temp.sa_row('F', 'Ana''s points per post add up to her creator points, the first post including her share of Ben''s take; one reader at Growing (a count, never a name)',
    pg_temp.sa_err(a) is null
      and (select sum((e ->> 'points')::numeric) from jsonb_array_elements(a -> 'posts') e)
          = (select sum(points) from sim.shadow_ledger where member_id = ana and kind in ('creator', 'reaction_original'))
      and (select (e ->> 'reaction_points')::numeric > 0 from jsonb_array_elements(a -> 'posts') e where e ->> 'post_id' = pg_temp.sa_i('a1')::text)
      and a -> 'readers_by_level' = pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('level', 2, 'name', 'Growing', 'readers', 1)),
    'posts ' || coalesce((a -> 'posts')::text, a::text) || '; readers ' || coalesce((a -> 'readers_by_level')::text, '-'));
  perform pg_temp.sa_row('F', 'milestones are the seven recognition milestones, reached on lifetime points; no money value anywhere',
    (select array_agg((e ->> 'points')::integer order by (e ->> 'points')::integer) from jsonb_array_elements(b -> 'milestones') e) = array[100, 250, 500, 1000, 1500, 2000, 2500]
      and (select bool_and((e ->> 'reached')::boolean = (lifetime >= (e ->> 'points')::numeric)) from jsonb_array_elements(b -> 'milestones') e)
      and b::text !~* '(\mcents?\M|dollar|money|currency|CA\$|\musd\M|\mcad\M)' and a::text !~* '(\mcents?\M|dollar|money|currency|CA\$|\musd\M|\mcad\M)',
    'milestones ' || coalesce((b -> 'milestones')::text, '-'));
  perform pg_temp.sa_row('F', 'reading the pilot views wrote nothing, live or shadow',
    pg_catalog.jsonb_build_array((select count(*) from sim.shadow_ledger), (select count(*) from sim.shadow_pairs),
                                 (select count(*) from sim.shadow_qualifications), pg_temp.sa_live_all()) = before, '-');
end $$;

-- together: all five on (they are now), one more round, then all off again.
do $$
declare
  ana uuid := pg_temp.sa_p('ana'); ben uuid := pg_temp.sa_p('ben'); cy uuid := pg_temp.sa_p('cy');
  feats jsonb := pg_temp.sa_get(cy, 'select public.app_features()');
  r jsonb; t2 uuid;
begin
  r := pg_temp.sa_take(cy, pg_temp.sa_i('a2'), 'Cy''s take with everything on (test data).');
  t2 := case when pg_temp.sa_err(r) is null then (r #>> '{}')::uuid end;
  perform pg_temp.sa_row('together', 'with all five on: app_features says so; a take, a reply on it and the bell work together',
    feats ->> 'reactions' = 'true' and feats ->> 'conversations' = 'true' and feats ->> 'activity_centre' = 'true' and feats ->> 'pilot_split' = 'true'
      and t2 is not null
      and pg_temp.sa_err(pg_temp.sa_try(ana, pg_catalog.format('select public.app_add_conversation_comment(%L::uuid, %L, gen_random_uuid(), null)', t2, 'Ana answers Cy''s take (test data).'))) is null
      and exists (select 1 from jsonb_array_elements(pg_temp.sa_try(ana, 'select public.app_activity()') -> 'items') e where e ->> 'kind' = 'take' and e ->> 'post_id' = t2::text)
      and pg_temp.sa_err(pg_temp.sa_try(ben, 'select public.app_my_pilot_split()')) is null,
    'take ' || r::text);
end $$;
select pg_temp.sa_switch(false, array['shadow_engine', 'reactions', 'conversations', 'activity_centre', 'pilot_split']);
do $$
declare
  ben uuid := pg_temp.sa_p('ben');
  errs text[];
begin
  errs := array[
    pg_temp.sa_err(pg_temp.sa_try(ben, pg_catalog.format('select public.app_create_reaction(%L::uuid, %L, gen_random_uuid())', pg_temp.sa_i('a2'), 'Off again'))),
    pg_temp.sa_err(pg_temp.sa_try(ben, 'select public.app_activity_summary()')),
    pg_temp.sa_err(pg_temp.sa_try(ben, 'select public.app_my_pilot_split()')),
    pg_temp.sa_err(pg_temp.sa_try(current_setting('sa.founder')::uuid, 'select public.app_founder_shadow_run()'))];
  perform pg_temp.sa_row('together', 'all off again: the new functions answer not_available; the takes, replies and shadow entries made stay',
    errs = array['not_available', 'not_available', 'not_available', 'not_available']
      and exists (select 1 from social.reactions x where x.post_id = pg_temp.sa_i('t1'))
      and exists (select 1 from social.comment_replies x where x.comment_id = pg_temp.sa_i('r1'))
      and exists (select 1 from sim.shadow_ledger l where l.member_id = ben),
    'answers ' || errs::text);
end $$;

-- live: nothing in the live economy changed, apart from the three test reads.
do $$
begin
  perform pg_temp.sa_row('live', 'every real member''s loyalty ledger, points ledger and awards are exactly as before; the test members hold only their three test reads and ordinary points',
    pg_temp.sa_live() = (select live from sa_live_before)
      and (select count(*) from sim.loyalty_awards a join sa_people p on p.id = a.member_id) = 3,
    'before ' || (select live from sa_live_before)::text || '; after ' || pg_temp.sa_live()::text || '; test members'' ordinary points: '
      || coalesce((select string_agg(l.action || ' ' || l.points, ', ' order by l.id) from sim.points_ledger l join sa_people p on p.id = l.member_id), 'none'));
end $$;

-- gate: the launch gate is exactly as it began, and every membership given here is a marked acceptance tester.
do $$
begin
  perform pg_temp.sa_row('gate', 'the launch gate is as it began; every membership given here is a marked acceptance tester',
    not ((select s.external_access_approved::text from ops.member_launch_settings s where s.id) is distinct from current_setting('sa.gate_open'))
      and (select count(*) filter (where e.action = 'external_access_opened') - count(*) filter (where e.action = 'external_access_closed')
           from ops.member_launch_events e where e.actor = 'staging-acceptance') = 0
      and coalesce(current_setting('sa.gate', true), '') = ''
      and not exists (select 1 from ops.member_access a where a.updated_by = 'staging-acceptance'
                      and (a.cohort <> 'tester' or not exists (select 1 from auth.users u where u.id = a.user_id
                                                                 and u.raw_user_meta_data ->> 'staging_acceptance' = 'true'))),
    'external access open at start: ' || current_setting('sa.gate_open'));
end $$;

\echo ''
\echo '=== SP-PRODUCT-003 B to F acceptance rows (all inside this transaction; rolled back below) ==='
select row_id as "row", criterion, case when pass then 'pass' else 'FAIL' end as result, evidence from sa_result order by n;

do $$
declare
  bad text;
  rows_seen text;
begin
  select string_agg(distinct row_id, ', ') into bad from sa_result where not pass;
  select string_agg(distinct row_id, ',' order by row_id) into rows_seen from sa_result;
  if bad is not null then
    raise exception 'SP-PRODUCT-003 B-F ACCEPTANCE: FAIL (rows %; nothing kept)', bad;
  elsif rows_seen is distinct from 'B,C,D,E,F,gate,live,off,together' then
    raise exception 'SP-PRODUCT-003 B-F ACCEPTANCE: FAIL (only rows % ran; nothing kept)', rows_seen;
  else
    raise notice 'SP-PRODUCT-003 B-F ACCEPTANCE: PASS (rows off, C, D, E, B, F, together, live, gate; % checks; nothing kept)', (select count(*) from sa_result);
  end if;
end $$;

rollback;
