-- STAGING ONLY. SP-PRODUCT-007 visual first (20270130500000), with visual_first ON as the founder turned it on, in ONE
-- transaction that is ALWAYS ROLLED BACK. Run by scripts/db/staging-acceptance.sh (manifest
-- scripts/db/staging-acceptance/MANIFEST; workflow "Staging acceptance", suite sql), or by hand:
--   STAGING_FOUNDER_ACCOUNT_ID=... psql "$STAGING_DB_URL" -X -f scripts/db/staging-acceptance/sp007-visual-first.sql
-- Ends with one line: VISUAL FIRST ACCEPTANCE: PASS, or an error naming the rows that failed.
--
-- This script never changes a switch, not even inside its transaction: it reads visual_first as Staging has it and
-- refuses while it is off. Its accounts and posts are test data inside this transaction only (the accounts made by
-- scripts/db/staging-acceptance/accounts-lib.sql, tester members on @staging-acceptance.invalid, with the launch gate
-- opened and closed again inside this transaction, as the other acceptance scripts do). The text posts are written
-- here as existing (historical) posts would be: the member functions no longer publish them.
--
--   T has only a text post. V has a captioned photo post, an older photo post and a text post. R has a take on V's
--   photo, a take on V's text post and a repost of V's text post. W follows T, V and R. N follows no one and shares
--   a topic with T and V that nobody else uses (so both would lead N's suggestions).
--
-- Rows: publish (a text post is refused with media_required and stores nothing; a written take still publishes, or since
-- 20270131970000 is refused with reaction_video_required; R's takes are then written as stored written takes),
-- home (W's Home, Following and the older feed list the photo posts and the take on the photo, never a text post or
-- the take on it; the photo post's caption comes with its picture), strip (the Clique strip and catch up count photo
-- posts only), discover (N's Discover feed and content), search (the photo post is found, text posts are not),
-- reposts (R's repost of a text post is left out of R's Reposts), profile (others see V's photo posts and counts that
-- match; T's grid for others is empty, with zero counts, not an error), pages (V's grid pages one post at a time with
-- no repeat, no text post, then an empty page), owner (V, T and R still see their own text posts, takes and counts),
-- recommendations (V is suggested, T is not, T is still found by name and keeps their follower), link (a text post's
-- own page still opens), staging (on Staging's own content: whatever N's Discover, Discover content and search
-- return is listable, and the standalone text posts stored on Staging are still there: none removed, none deleted
-- since visual_first was turned on), kept (nothing stored changed while all of the above was read), gate.
--
-- Refuses, changing nothing: member Production (env_identity.marker), a database whose launch founder is not
-- STAGING_FOUNDER_ACCOUNT_ID, a database without 20270130500000, visual_first off (or the takes and profile tab switches off), and a connection that is not the
-- database owner.
\set ON_ERROR_STOP on
\pset footer off
\pset null '-'
\set embedded 1
\getenv sa_founder STAGING_FOUNDER_ACCOUNT_ID
\if :{?sa_founder}
\else
  \set sa_founder ''
\endif

begin;
set local lock_timeout = '10s';
set local statement_timeout = '300s';
select set_config('sa.founder', lower(btrim(:'sa_founder')), true) <> '' as founder_given,
       set_config('sa.salt', gen_random_uuid()::text, true) is not null as run_salt;

-- 0. Where we are. Nothing has been changed yet.
do $$
declare
  v_founder text := current_setting('sa.founder');
begin
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); the visual first acceptance runs on staging only';
  end if;
  if v_founder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id = v_founder::uuid) then
    raise exception 'refused: this database''s launch founder is not the staging founder account (STAGING_FOUNDER_ACCOUNT_ID); the visual first acceptance runs on staging only';
  end if;
  if pg_catalog.to_regprocedure('social.post_listable(uuid)') is null then
    raise exception 'refused: social.post_listable is missing: 20270130500000_sp007_visual_first is not applied here';
  end if;
  if not ops.feature_on('visual_first') then
    raise exception 'refused: visual_first is off here; this acceptance checks Staging with it on (turn it on in the Control Center first)';
  end if;
  if not (ops.feature_on('reactions') and ops.feature_on('profile_reactions') and ops.feature_on('profile_reposts')) then
    raise exception 'refused: reactions, profile_reactions and profile_reposts must be on here (as on Staging) for the takes and profile tabs this acceptance reads';
  end if;
  if not pg_catalog.has_function_privilege('ops.set_external_access(text, boolean, text)', 'execute') then
    raise exception 'refused: the connection is not the database owner';
  end if;
end $$;
select set_config('sa.gate_open', (select s.external_access_approved::text from ops.member_launch_settings s where s.id), true) as gate_open_at_start;

\ir accounts-lib.sql

create temporary table sa_result (n serial, row_id text, criterion text, pass boolean, evidence text) on commit drop;
create function pg_temp.sa_row(p_row text, p_criterion text, p_pass boolean, p_evidence text) returns void language sql as $$
  insert into sa_result (row_id, criterion, pass, evidence) values (p_row, p_criterion, coalesce(p_pass, false), left(coalesce(p_evidence, '-'), 500)) $$;
create temporary table sa_people (k text primary key, id uuid not null) on commit drop;
create temporary table sa_posts (k text primary key, id uuid not null) on commit drop;
create function pg_temp.sa_p(p_k text) returns uuid language sql stable as $$ select id from sa_people where k = p_k $$;
create function pg_temp.vf(p_k text) returns uuid language sql stable as $$ select id from sa_posts where k = p_k $$;
-- The ids a listing returns for member p_k (p_sql selects rows with an id column).
create function pg_temp.vf_ids(p_k text, p_sql text) returns uuid[] language sql as $$
  select coalesce(array(select (x #>> '{}')::uuid
                        from pg_catalog.jsonb_array_elements(pg_temp.sa_get(pg_temp.sa_p(p_k), 'select coalesce(jsonb_agg(z.id), ''[]''::jsonb) from (' || p_sql || ') z')) x), '{}') $$;
create function pg_temp.vf_has(a uuid[], p_post text) returns boolean language sql stable as $$ select pg_temp.vf(p_post) = any (a) $$;
create function pg_temp.vf_stored() returns text language sql as $$
  select concat_ws('|', (select count(*) from social.posts), (select count(*) from social.reactions), (select count(*) from social.reposts),
                   (select count(*) from social.likes), (select count(*) from social.comments), (select count(*) from social.follows),
                   (select count(*) from social.clique_members), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                   (select md5(string_agg(id::text || body || coalesce(media_kind, '') || coalesce(deleted_at::text, ''), ',' order by id)) from social.posts)) $$;
-- A standalone text post as visual first defines it (no media, not a take, not the official account's).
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
create function pg_temp.vf_text_original(p_post uuid) returns boolean language sql stable as $$
  select exists (select 1 from social.posts s where s.id = p_post and s.media_kind is null
                   and not exists (select 1 from social.reactions x where x.post_id = s.id)
                   and not exists (select 1 from social.official_account oa where oa.user_id = s.author_id)) $$;

-- 1. The test accounts and their posts (inside this transaction only).
do $$
declare
  s text := current_setting('sa.salt');
  tag text := left(replace(current_setting('sa.salt'), '-', ''), 8);
  p record;
  r jsonb;
begin
  perform set_config('sa.tag', tag, true);
  perform pg_temp.sa_gate(true);
  for p in select * from (values ('t', 'Visual first acceptance T'), ('v', 'Visual first acceptance V'), ('r', 'Visual first acceptance R'),
                                 ('w', 'Visual first acceptance W'), ('n', 'Visual first acceptance N')) x(k, display) loop
    insert into sa_people values (p.k, pg_temp.sa_account(pg_temp.sa_id(s, 'vf-' || p.k), 'sa-' || tag || '-vf-' || p.k || '@staging-acceptance.invalid',
                                                         p.display, 'sa_' || tag || '_vf_' || p.k, true, true, true, null));
  end loop;
  perform pg_temp.sa_gate(false);
  insert into social.follows (follower_id, creator_id, followed_at)
  select pg_temp.sa_p('w'), pg_temp.sa_p(c), now() - interval '10 days' from unnest(array['t', 'v', 'r']) c;
  -- Existing posts, a day old: T's text post and V's text post as they were published before visual first; V's two
  -- photo posts as the app publishes them (pg_temp.sa_post: visual_first is on, so they are photo posts).
  insert into social.posts (author_id, body, client_request_id) values (pg_temp.sa_p('t'), 'tangerine' || tag || ' words only (test data)', gen_random_uuid())
  returning 't_text', id into p;
  insert into sa_posts values ('t_text', p.id);
  insert into social.posts (author_id, body, client_request_id) values (pg_temp.sa_p('v'), 'marmalade' || tag || ' words only (test data)', gen_random_uuid())
  returning 'v_text', id into p;
  insert into sa_posts values ('v_text', p.id);
  insert into sa_posts values ('v_photo', pg_temp.sa_post(pg_temp.sa_p('v'), 'kumquat' || tag || ' the caption of a photo (test data)'));
  insert into sa_posts values ('v_old', pg_temp.sa_post(pg_temp.sa_p('v'), 'an older photo (test data)'));
  update social.posts set created_at = now() - interval '1 day' where id in (pg_temp.vf('t_text'), pg_temp.vf('v_text'), pg_temp.vf('v_photo'));
  update social.posts set created_at = now() - interval '2 days' where id = pg_temp.vf('v_old');
  -- R's two takes and repost, through R's own functions.
  r := pg_temp.sa_take(pg_temp.sa_p('r'), pg_temp.vf('v_photo'), 'quince take on the photo (test data)');
  insert into sa_posts values ('take_photo', (r #>> '{}')::uuid);
  r := pg_temp.sa_take(pg_temp.sa_p('r'), pg_temp.vf('v_text'), 'medlar take on the words (test data)');
  insert into sa_posts values ('take_text', (r #>> '{}')::uuid);
  perform pg_temp.sa_get(pg_temp.sa_p('r'), pg_catalog.format('select public.app_repost(%L::uuid)', pg_temp.vf('v_text')));
  update social.posts set created_at = now() - interval '1 hour' where id in (pg_temp.vf('take_photo'), pg_temp.vf('take_text'));
  -- N shares the least used active topic with T and V only.
  insert into social.member_topics (user_id, topic)
  select pg_temp.sa_p('n'), t.slug from social.topics t where t.active
  order by (select count(*) from social.creator_topics ct where ct.topic = t.slug), t.slug limit 1;
  insert into social.creator_topics (user_id, topic)
  select pg_temp.sa_p(c), mt.topic from social.member_topics mt, unnest(array['t', 'v']) c where mt.user_id = pg_temp.sa_p('n');
  perform set_config('sa.stored', pg_temp.vf_stored(), true);
end $$;

-- Row publish.
do $$
declare
  r jsonb;
  before text := pg_temp.vf_stored();
begin
  r := pg_temp.sa_try(pg_temp.sa_p('w'), 'select public.app_create_post(''just words (test data)'', gen_random_uuid())');
  perform pg_temp.sa_row('publish', 'a post without a photo or video is refused with media_required and stores nothing',
    r ->> 'error' = 'media_required' and pg_temp.vf_stored() = before, r::text);
  r := pg_temp.sa_try(pg_temp.sa_p('w'), 'select public.app_create_post(''just words (test data)'')');
  perform pg_temp.sa_row('publish', 'the older app_create_post(text) refuses it too', r ->> 'error' = 'media_required' and pg_temp.vf_stored() = before, r::text);
  r := pg_temp.sa_try(pg_temp.sa_p('w'), pg_catalog.format('select public.app_create_reaction(%L::uuid, %L, gen_random_uuid())', pg_temp.vf('v_photo'), 'a written take (test data)'));
  if pg_temp.sa_v83() then
    perform pg_temp.sa_row('publish', 'a written take is refused with reaction_video_required and stores nothing (20270131970000: reactions are videos)',
      r ->> 'error' = 'reaction_video_required' and pg_temp.vf_stored() = before, r::text);
  else
    perform pg_temp.sa_row('publish', 'a written take still publishes',
      pg_catalog.jsonb_typeof(r) = 'string' and exists (select 1 from social.reactions x where x.post_id = (r #>> '{}')::uuid), r::text);
  end if;
  -- The take stays (takes are permanent); from here, nothing more may change.
  perform set_config('sa.stored', pg_temp.vf_stored(), true);
exception when others then
  perform pg_temp.sa_row('publish', 'publishing', false, 'error: ' || sqlerrm);
end $$;

-- Rows home, strip, discover, search, reposts.
do $$
declare
  a uuid[];
  r jsonb;
begin
  a := pg_temp.vf_ids('w', 'select id from public.app_home_feed_page(''all'', null, null, 50)');
  perform pg_temp.sa_row('home', 'Home lists the photo posts and the take on the photo; no text post and no take on one',
    pg_temp.vf_has(a, 'v_photo') and pg_temp.vf_has(a, 'take_photo') and not pg_temp.vf_has(a, 't_text') and not pg_temp.vf_has(a, 'v_text')
      and not pg_temp.vf_has(a, 'take_text'), a::text);
  r := pg_temp.sa_get(pg_temp.sa_p('w'), pg_catalog.format('select to_jsonb(h) from public.app_home_feed_page(''all'', null, null, 50) h where h.id = %L', pg_temp.vf('v_photo')));
  perform pg_temp.sa_row('home', 'the photo post comes with its caption and its picture',
    r ->> 'body' = 'kumquat' || current_setting('sa.tag') || ' the caption of a photo (test data)' and pg_catalog.jsonb_typeof(r -> 'media') = 'object', left(r::text, 300));
  a := pg_temp.vf_ids('w', 'select id from public.app_home_feed_page(''following'', null, null, 50)');
  perform pg_temp.sa_row('home', 'Following lists no text post', pg_temp.vf_has(a, 'v_photo') and not pg_temp.vf_has(a, 't_text') and not pg_temp.vf_has(a, 'v_text'), a::text);
  a := pg_temp.vf_ids('w', 'select id from public.app_feed_items_page(null, null, 50, ''all'')');
  perform pg_temp.sa_row('home', 'the older feed lists no text post', pg_temp.vf_has(a, 'v_photo') and not pg_temp.vf_has(a, 't_text') and not pg_temp.vf_has(a, 'v_text'), a::text);

  a := pg_temp.vf_ids('w', 'select id from public.app_unseen_creators()');
  perform pg_temp.sa_row('strip', 'the Clique strip has V (unseen photo posts), not T (only text)',
    pg_temp.sa_p('v') = any (a) and not pg_temp.sa_p('t') = any (a), a::text);
  r := pg_temp.sa_get(pg_temp.sa_p('w'), pg_catalog.format('select u.unseen_count from public.app_unseen_creators() u where u.id = %L', pg_temp.sa_p('v')));
  perform pg_temp.sa_row('strip', 'V''s unseen count is 2 (the two photo posts, not the text post)', (r #>> '{}')::int = 2, r::text);
  a := pg_temp.vf_ids('w', pg_catalog.format('select id from public.app_catch_up(%L::uuid)', pg_temp.sa_p('t')));
  perform pg_temp.sa_row('strip', 'catching up with T lists nothing (an empty list, not an error)', a = '{}', a::text);

  a := pg_temp.vf_ids('n', 'select id from public.app_discover_feed(null, 50)');
  perform pg_temp.sa_row('discover', 'N''s Discover feed lists no text post and no take on one',
    not pg_temp.vf_has(a, 't_text') and not pg_temp.vf_has(a, 'v_text') and not pg_temp.vf_has(a, 'take_text'), a::text);
  a := pg_temp.vf_ids('n', 'select id from public.app_discover_content(null, 50)');
  perform pg_temp.sa_row('discover', 'N''s Discover content lists no text post', not pg_temp.vf_has(a, 't_text') and not pg_temp.vf_has(a, 'v_text'), a::text);

  a := pg_temp.vf_ids('n', pg_catalog.format('select id from public.app_search_posts(%L, 30)', 'kumquat' || current_setting('sa.tag')));
  perform pg_temp.sa_row('search', 'search finds the photo post by its caption', a = array[pg_temp.vf('v_photo')], a::text);
  a := pg_temp.vf_ids('n', pg_catalog.format('select id from public.app_search_posts(%L, 30)', 'tangerine' || current_setting('sa.tag')))
       || pg_temp.vf_ids('n', pg_catalog.format('select id from public.app_search_posts(%L, 30)', 'marmalade' || current_setting('sa.tag')));
  perform pg_temp.sa_row('search', 'search finds neither text post', a = '{}', a::text);

  a := pg_temp.vf_ids('w', pg_catalog.format('select id from public.app_member_shares_page(%L::uuid, null, 50)', pg_temp.sa_p('r')));
  perform pg_temp.sa_row('reposts', 'R''s Reposts leave out the repost of a text post', a = '{}', a::text);
exception when others then
  perform pg_temp.sa_row('home', 'listing', false, 'error: ' || sqlerrm);
end $$;

-- Rows profile, pages, owner, recommendations, link.
do $$
declare
  a uuid[];
  b uuid[];
  c uuid[];
  r jsonb;
  last record;
begin
  a := pg_temp.vf_ids('w', pg_catalog.format('select id from public.app_member_posts_page(%L::uuid, null, null, 50)', pg_temp.sa_p('v')));
  r := pg_temp.sa_get(pg_temp.sa_p('w'), pg_catalog.format('select public.app_member_post_counts(%L::uuid)', pg_temp.sa_p('v')));
  perform pg_temp.sa_row('profile', 'others see V''s two photo posts, and V''s counts match (2 posts)',
    a = array[pg_temp.vf('v_photo'), pg_temp.vf('v_old')] and r = '{"originals": 2, "reactions": 0, "reposts": 0}'::jsonb, a::text || ' ' || r::text);
  a := pg_temp.vf_ids('w', pg_catalog.format('select id from public.app_member_posts_kind_page(%L::uuid, ''originals'', null, null, 50)', pg_temp.sa_p('t')));
  r := pg_temp.sa_get(pg_temp.sa_p('w'), pg_catalog.format('select public.app_member_post_counts(%L::uuid)', pg_temp.sa_p('t')));
  perform pg_temp.sa_row('profile', 'T''s grid is empty for others, with zero counts (the empty state, not an error)',
    a = '{}' and r = '{"originals": 0, "reactions": 0, "reposts": 0}'::jsonb, a::text || ' ' || r::text);
  a := pg_temp.vf_ids('w', pg_catalog.format('select id from public.app_member_posts_kind_page(%L::uuid, ''reactions'', null, null, 50)', pg_temp.sa_p('r')));
  r := pg_temp.sa_get(pg_temp.sa_p('w'), pg_catalog.format('select public.app_member_post_counts(%L::uuid)', pg_temp.sa_p('r')));
  perform pg_temp.sa_row('profile', 'others see R''s take on the photo only, and R''s counts match (1 take)',
    a = array[pg_temp.vf('take_photo')] and r = '{"originals": 0, "reactions": 1, "reposts": 0}'::jsonb, a::text || ' ' || r::text);

  -- Pages of one: V's grid for W, newest first.
  a := pg_temp.vf_ids('w', pg_catalog.format('select id from public.app_member_posts_page(%L::uuid, null, null, 1)', pg_temp.sa_p('v')));
  select s.created_at, s.id into last from social.posts s where s.id = a[1];
  b := pg_temp.vf_ids('w', pg_catalog.format('select id from public.app_member_posts_page(%L::uuid, %L::timestamptz, %L::uuid, 1)', pg_temp.sa_p('v'), last.created_at, last.id));
  select s.created_at, s.id into last from social.posts s where s.id = b[1];
  c := case when last.id is null then '{}'::uuid[]
            else pg_temp.vf_ids('w', pg_catalog.format('select id from public.app_member_posts_page(%L::uuid, %L::timestamptz, %L::uuid, 1)', pg_temp.sa_p('v'), last.created_at, last.id)) end;
  perform pg_temp.sa_row('pages', 'V''s grid pages one post at a time: the photo, the older photo, then an empty page (no text post, no repeat)',
    a = array[pg_temp.vf('v_photo')] and b = array[pg_temp.vf('v_old')] and c = '{}', a::text || ' ' || b::text || ' ' || c::text);

  a := pg_temp.vf_ids('v', pg_catalog.format('select id from public.app_member_posts_page(%L::uuid, null, null, 50)', pg_temp.sa_p('v')));
  r := pg_temp.sa_get(pg_temp.sa_p('v'), pg_catalog.format('select public.app_member_post_counts(%L::uuid)', pg_temp.sa_p('v')));
  perform pg_temp.sa_row('owner', 'V sees all three of their own posts, the text post included, and counts 3',
    pg_temp.vf_has(a, 'v_text') and pg_temp.vf_has(a, 'v_photo') and pg_temp.vf_has(a, 'v_old')
      and r = '{"originals": 3, "reactions": 0, "reposts": 0}'::jsonb, a::text || ' ' || r::text);
  a := pg_temp.vf_ids('t', pg_catalog.format('select id from public.app_member_posts_kind_page(%L::uuid, ''originals'', null, null, 50)', pg_temp.sa_p('t')));
  perform pg_temp.sa_row('owner', 'T still sees their own text post', a = array[pg_temp.vf('t_text')], a::text);
  a := pg_temp.vf_ids('r', pg_catalog.format('select id from public.app_member_posts_kind_page(%L::uuid, ''reactions'', null, null, 50)', pg_temp.sa_p('r')));
  perform pg_temp.sa_row('owner', 'R sees both of their own takes', pg_temp.vf_has(a, 'take_photo') and pg_temp.vf_has(a, 'take_text'), a::text);

  a := pg_temp.vf_ids('n', 'select id from public.app_suggested_creators(20)');
  perform pg_temp.sa_row('recommendations', 'V is suggested to N, T is not', pg_temp.sa_p('v') = any (a) and not pg_temp.sa_p('t') = any (a), a::text);
  a := pg_temp.vf_ids('n', 'select id from public.app_discover_people(null, null, 50)');
  perform pg_temp.sa_row('recommendations', 'Discover people has V, not T', pg_temp.sa_p('v') = any (a) and not pg_temp.sa_p('t') = any (a), a::text);
  a := pg_temp.vf_ids('n', 'select id from public.app_discover_people_cards(null, null, 50)');
  perform pg_temp.sa_row('recommendations', 'the people cards leave T out', not pg_temp.sa_p('t') = any (a), a::text);
  a := pg_temp.vf_ids('n', pg_catalog.format('select id from public.app_discover_people(%L, null, 50)', 'sa_' || current_setting('sa.tag') || '_vf_t'));
  perform pg_temp.sa_row('recommendations', 'T is still found by name and keeps their follower',
    pg_temp.sa_p('t') = any (a) and exists (select 1 from social.follows f where f.follower_id = pg_temp.sa_p('w') and f.creator_id = pg_temp.sa_p('t')), a::text);

  a := pg_temp.vf_ids('w', pg_catalog.format('select id from public.app_post(%L::uuid)', pg_temp.vf('v_text')));
  perform pg_temp.sa_row('link', 'V''s text post still opens by its link', a = array[pg_temp.vf('v_text')], a::text);
exception when others then
  perform pg_temp.sa_row('profile', 'profiles', false, 'error: ' || sqlerrm);
end $$;

-- Row staging: Staging's own content.
do $$
declare
  a uuid[];
  bad uuid[];
  -- When visual_first was turned on: its last recorded change to on, else the switch's own last change.
  v_on timestamptz := coalesce((select max(e.changed_at) from ops.feature_switch_events e where e.feature = 'visual_first' and e.enabled),
                               (select f.updated_at from ops.feature_switches f where f.feature = 'visual_first' and f.enabled));
  v_kept bigint;
  v_deleted bigint;
begin
  a := pg_temp.vf_ids('n', 'select id from public.app_discover_feed(null, 50)')
       || pg_temp.vf_ids('n', 'select id from public.app_discover_content(null, 50)')
       || pg_temp.vf_ids('n', 'select id from public.app_search_posts(''the'', 30)')
       || pg_temp.vf_ids('n', 'select id from public.app_search_posts(''post'', 30)');
  bad := array(select x from unnest(a) x where not social.post_listable(x));
  perform pg_temp.sa_row('staging', 'on Staging''s own content, everything N''s Discover, Discover content and search return is listable (no text post)',
    bad = '{}', pg_catalog.format('%s returned, not listable: %s', pg_catalog.cardinality(a), bad));
  select count(*) filter (where s.deleted_at is null), count(*) filter (where s.deleted_at >= v_on) into v_kept, v_deleted
  from social.posts s where pg_temp.vf_text_original(s.id) and not exists (select 1 from sa_posts p where p.id = s.id);
  perform pg_temp.sa_row('staging', 'the standalone text posts stored on Staging are still there: none deleted since visual_first was turned on',
    v_on is not null and v_deleted = 0,
    pg_catalog.format('turned on %s; %s text posts kept (hidden from listings); %s deleted since', v_on, v_kept, v_deleted));
exception when others then
  perform pg_temp.sa_row('staging', 'Staging content', false, 'error: ' || sqlerrm);
end $$;

-- Row kept, row gate.
do $$
begin
  perform pg_temp.sa_row('kept', 'nothing stored changed while every surface above was read (posts, takes, reposts, likes, comments, follows, Cliques, ledgers)',
    pg_temp.vf_stored() = current_setting('sa.stored'), 'before ' || current_setting('sa.stored') || ', after ' || pg_temp.vf_stored());
  perform pg_temp.sa_row('gate', 'the launch gate is as it began; every membership given here is a marked acceptance tester; visual_first is still on',
    not ((select s.external_access_approved::text from ops.member_launch_settings s where s.id) is distinct from current_setting('sa.gate_open'))
      and (select count(*) filter (where e.action = 'external_access_opened') - count(*) filter (where e.action = 'external_access_closed')
           from ops.member_launch_events e where e.actor = 'staging-acceptance') = 0
      and coalesce(current_setting('sa.gate', true), '') = ''
      and not exists (select 1 from ops.member_access a where a.updated_by = 'staging-acceptance'
                      and (a.cohort <> 'tester' or not exists (select 1 from auth.users u where u.id = a.user_id
                                                                 and u.raw_user_meta_data ->> 'staging_acceptance' = 'true')))
      and ops.feature_on('visual_first'),
    'external access open at start: ' || current_setting('sa.gate_open'));
end $$;

\echo ''
\echo '=== Visual first acceptance rows (all inside this transaction; rolled back below) ==='
select row_id as "row", criterion, case when pass then 'pass' else 'FAIL' end as result, evidence from sa_result order by n;

do $$
declare
  bad text;
  rows_seen text;
begin
  select string_agg(distinct row_id, ', ') into bad from sa_result where not pass;
  select string_agg(distinct row_id, ',' order by row_id) into rows_seen from sa_result;
  if bad is not null then
    raise exception 'VISUAL FIRST ACCEPTANCE: FAIL (rows %; nothing kept)', bad;
  elsif rows_seen is distinct from 'discover,gate,home,kept,link,owner,pages,profile,publish,recommendations,reposts,search,staging,strip' then
    raise exception 'VISUAL FIRST ACCEPTANCE: FAIL (only rows % ran; nothing kept)', rows_seen;
  else
    raise notice 'VISUAL FIRST ACCEPTANCE: PASS (% checks; nothing kept)', (select count(*) from sa_result);
  end if;
end $$;

rollback;
