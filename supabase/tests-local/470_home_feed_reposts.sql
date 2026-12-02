-- TEST ONLY (throwaway databases). SP-UX-002 migration M4 (20261231700000):
-- Home is one card per original post; reposts by people the member follows
-- introduce posts by creators they don't follow, at the earliest first repost
-- among them, never moved again; attribution "A and 2 others reposted";
-- the coverage commitment (every eligible post by followed or Clique members
-- exactly once; the member's own posts left out by design, UX-43); never the
-- member's own posts or reposts; the Following and My Clique filters; visitor
-- Reposts behind the profile_reposts switch (off).
--
--   F  = ...0b470001 founder (for the switch)
--   D  = 0010 the member reading Home
--   A, B, C, E = 0011..0014 followed by D (C is in D's Clique)
--   M  = 0015 followed, muted by D        K = 0016 followed, blocks D
--   S  = 0017 followed, suspended         H = 0018 followed, profile hidden by moderation
--   X  = 0020 creator D does not follow   Y = 0021 creator D follows
--   Q  = 0022 creator D blocked           Z = 0023 not followed by D
\set ON_ERROR_STOP on

create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-00000b47' || n)::uuid $$;
grant execute on function pg_temp.u(text) to authenticated, anon;
create function pg_temp.err(sql text) returns text language plpgsql as $$
begin
  execute sql;
  return null;
exception when others then
  return sqlerrm;
end;
$$;
grant execute on function pg_temp.err(text) to authenticated, anon;
create function pg_temp.as_member(n text) returns void language sql as $$
  select set_config('request.jwt.claims', pg_catalog.json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
$$;
grant execute on function pg_temp.as_member(text) to authenticated, anon;

-- The switch is created off, and the list knows it.
do $$
begin
  if (select enabled from ops.feature_switches where feature = 'profile_reposts') is distinct from false
     or (select updated_by from ops.feature_switches where feature = 'profile_reposts') <> 'migration'
     or exists (select 1 from ops.feature_switch_events where feature = 'profile_reposts') then
    raise exception 'FAIL: home reposts: the profile_reposts switch was not created off by the migration';
  end if;
  raise notice 'PASS: home reposts: profile_reposts exists, off, set by the migration, with no recorded change';
end $$;

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select pg_temp.u(n), 'hfr-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0010', '0011', '0012', '0013', '0014', '0015', '0016', '0017', '0018', '0020', '0021', '0022', '0023']) n;
reset role;
update public.profiles p set username = 'hfr_' || n, display_name = 'Hfr ' || n
from unnest(array['0001', '0010', '0011', '0012', '0013', '0014', '0015', '0016', '0017', '0018', '0020', '0021', '0022', '0023']) n where p.id = pg_temp.u(n);
create temp table hfr_founder as select founder_user_id from ops.member_launch_settings where id;
update ops.member_launch_settings set founder_user_id = pg_temp.u('0001') where id;
select ops.grant_member_access(pg_temp.u('0001'), 'founder', 'hfr-test');
select ops.grant_member_access(pg_temp.u(n), 'fan', 'hfr-test')
from unnest(array['0010', '0011', '0012', '0013', '0014', '0015', '0016', '0017', '0018', '0020', '0021', '0022', '0023']) n;

-- D follows A, B, C, E, M, K, S, H and Y (not X, Q or Z); C is in D's Clique; D mutes M and blocks Q; K blocks D.
insert into social.follows (follower_id, creator_id)
select pg_temp.u('0010'), pg_temp.u(n) from unnest(array['0011', '0012', '0013', '0014', '0015', '0016', '0017', '0018', '0021']) n;
insert into social.clique_members (fan_id, creator_id) values (pg_temp.u('0010'), pg_temp.u('0013'));
insert into social.mutes (member_id, creator_id) values (pg_temp.u('0010'), pg_temp.u('0015'));
insert into social.blocks (blocker_id, blocked_id) values (pg_temp.u('0010'), pg_temp.u('0022')), (pg_temp.u('0016'), pg_temp.u('0010'));

insert into social.posts (id, author_id, body, created_at) values
  (pg_temp.u('0a01'), pg_temp.u('0020'), 'Hfr X one, reposted by A, B and C', now() - interval '10 days'),
  (pg_temp.u('0a02'), pg_temp.u('0020'), 'Hfr X two, reposted only by muted M', now() - interval '9 days'),
  (pg_temp.u('0a03'), pg_temp.u('0020'), 'Hfr X three, reposted only by K (blocks D)', now() - interval '9 days'),
  (pg_temp.u('0a04'), pg_temp.u('0020'), 'Hfr X four, reposted only by suspended S and hidden H', now() - interval '9 days'),
  (pg_temp.u('0a05'), pg_temp.u('0020'), 'Hfr X five, reposted only by Z (not followed)', now() - interval '9 days'),
  (pg_temp.u('0a06'), pg_temp.u('0020'), 'Hfr X six, deleted, reposted by A', now() - interval '9 days'),
  (pg_temp.u('0a07'), pg_temp.u('0020'), 'Hfr X seven, reposted only by B', now() - interval '8 days'),
  (pg_temp.u('0a08'), pg_temp.u('0022'), 'Hfr Q one (D blocked Q), reposted by A', now() - interval '8 days'),
  (pg_temp.u('0b01'), pg_temp.u('0021'), 'Hfr Y one, followed, reposted by A and B', now() - interval '30 hours'),
  (pg_temp.u('0b02'), pg_temp.u('0021'), 'Hfr Y two, followed', now() - interval '20 days'),
  (pg_temp.u('0b03'), pg_temp.u('0013'), 'Hfr C one, Clique', now() - interval '7 hours'),
  (pg_temp.u('0b04'), pg_temp.u('0015'), 'Hfr M one, muted', now() - interval '2 hours'),
  (pg_temp.u('0b05'), pg_temp.u('0017'), 'Hfr S one, suspended', now() - interval '2 hours'),
  (pg_temp.u('0b06'), pg_temp.u('0016'), 'Hfr K one, blocks D', now() - interval '2 hours'),
  (pg_temp.u('0c01'), pg_temp.u('0010'), 'Hfr D own post', now() - interval '1 hour');
update social.posts set deleted_at = now() where id = pg_temp.u('0a06');
-- Reposts at chosen times (the first-time trigger records them).
insert into social.reposts (reposter_id, post_id, created_at) values
  (pg_temp.u('0011'), pg_temp.u('0a01'), now() - interval '5 hours'),
  (pg_temp.u('0012'), pg_temp.u('0a01'), now() - interval '4 hours'),
  (pg_temp.u('0013'), pg_temp.u('0a01'), now() - interval '3 hours'),
  (pg_temp.u('0015'), pg_temp.u('0a02'), now() - interval '3 hours'),
  (pg_temp.u('0016'), pg_temp.u('0a03'), now() - interval '3 hours'),
  (pg_temp.u('0017'), pg_temp.u('0a04'), now() - interval '3 hours'),
  (pg_temp.u('0018'), pg_temp.u('0a04'), now() - interval '3 hours'),
  (pg_temp.u('0023'), pg_temp.u('0a05'), now() - interval '3 hours'),
  (pg_temp.u('0011'), pg_temp.u('0a06'), now() - interval '3 hours'),
  (pg_temp.u('0012'), pg_temp.u('0a07'), now() - interval '6 hours'),
  (pg_temp.u('0011'), pg_temp.u('0a08'), now() - interval '3 hours'),
  (pg_temp.u('0011'), pg_temp.u('0b01'), now() - interval '90 minutes'),
  (pg_temp.u('0012'), pg_temp.u('0b01'), now() - interval '80 minutes');
-- Then S is suspended and H's profile is hidden by moderation.
insert into ops.enforcements (member_id, level, reason, starts_at, actor_id)
values (pg_temp.u('0017'), 'suspension', 'spam', now() - interval '1 day', pg_temp.u('0001'));
insert into social.profile_details (user_id, hidden_at) values (pg_temp.u('0018'), now())
on conflict (user_id) do update set hidden_at = now();

-- Every row of D's Home in one filter, paged p at a time, in order: position, id, time, names, count.
create function pg_temp.home(f text, p integer)
returns table (pos integer, post_id uuid, at timestamptz, names text, cnt integer, via text)
language plpgsql as $$
declare
  b_at timestamptz;
  b_id uuid;
  n integer := 0;
  r record;
  got integer;
begin
  loop
    got := 0;
    for r in select * from public.app_home_feed_page(f, b_at, b_id, p) loop
      got := got + 1;
      n := n + 1;
      pos := n; post_id := r.id; at := r.activity_at; cnt := r.reposter_count;
      names := (select string_agg(x ->> 'username', ',' order by o) from jsonb_array_elements(r.reposters) with ordinality t(x, o));
      via := r.reposted_by_username;
      b_at := r.activity_at; b_id := r.id;
      return next;
    end loop;
    exit when got < p;
    if n > 2000 then raise exception 'FAIL: home reposts: paging does not end'; end if;
  end loop;
end;
$$;
grant execute on function pg_temp.home(text, integer) to authenticated;
-- One post's card in D's Home as "names|count|time" (null when absent), and how many times it appears.
create function pg_temp.card(f text, p text) returns text language sql as $$
  select string_agg(coalesce(h.names, '') || '|' || h.cnt || '|' || h.at, ';') from pg_temp.home(f, 50) h where h.post_id = pg_temp.u(p);
$$;
grant execute on function pg_temp.card(text, text) to authenticated;
create function pg_temp.d_card(f text, p text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_member('0010');
  set local role authenticated;
  v := pg_temp.card(f, p);
  reset role;
  return v;
end;
$$;
create function pg_temp.d_home(f text, p integer)
returns table (pos integer, post_id uuid, at timestamptz, names text, cnt integer, via text) language plpgsql as $$
begin
  perform pg_temp.as_member('0010');
  set local role authenticated;
  return query select * from pg_temp.home(f, p);
  reset role;
end;
$$;
create function pg_temp.d_ids(f text, p integer) returns uuid[] language plpgsql as $$
declare v uuid[];
begin
  perform pg_temp.as_member('0010');
  set local role authenticated;
  v := (select array_agg(h.post_id order by h.pos) from pg_temp.home(f, p) h);
  reset role;
  return v;
end;
$$;

-- ===========================================================================
-- 1. Three followed reposters, one card: "A and 2 others reposted", at A's first repost.
do $$
declare
  c text := pg_temp.d_card('all', '0a01');
  at_a timestamptz := (select first_at from social.repost_firsts where reposter_id = pg_temp.u('0011') and post_id = pg_temp.u('0a01'));
begin
  if c is distinct from ('hfr_0011,hfr_0012|3|' || at_a) then
    raise exception 'FAIL: home reposts: X''s post reads % (expected one card, A and B named, 3 reposters, at A''s first repost %)', c, at_a;
  end if;
  raise notice 'PASS: home reposts: A, B and C repost X''s post: D sees exactly one card, "A and 2 others" (A and B named, 3 in all), at A''s first repost';
end $$;

-- The card carries X's identity and counts, and the reposted_by fields name A.
begin;
select pg_temp.as_member('0010');
set local role authenticated;
do $$
declare r record;
begin
  select * into r from public.app_home_feed_page('all', null, null, 50) h where h.id = pg_temp.u('0a01');
  if r.author_id <> pg_temp.u('0020') or r.author_username <> 'hfr_0020' or r.is_mine or r.like_count <> 0 or r.comment_count <> 0
     or r.reposted_by_id <> pg_temp.u('0011') or r.reposted_by_username <> 'hfr_0011'
     or r.reposters -> 0 ->> 'display_name' <> 'Hfr 0011' or r.created_at >= r.activity_at then
    raise exception 'FAIL: home reposts: the card is not X''s original post with A as the first reposter: %', row_to_json(r);
  end if;
  raise notice 'PASS: home reposts: the card is X''s original post (author, created time, counts), activity at the repost, A named first';
end $$;
commit;

-- Reposters D may not see never introduce or name: muted, blocking D, suspended, hidden, not followed; nor a deleted or blocked creator's post.
do $$
declare
  ids uuid[] := pg_temp.d_ids('all', 50);
begin
  if ids && array[pg_temp.u('0a02'), pg_temp.u('0a03'), pg_temp.u('0a04'), pg_temp.u('0a05'), pg_temp.u('0a06'), pg_temp.u('0a08'),
                  pg_temp.u('0b04'), pg_temp.u('0b05'), pg_temp.u('0b06')] then
    raise exception 'FAIL: home reposts: Home shows a post reposted only by a muted, blocking, suspended, hidden or unfollowed member, a deleted post, or a muted, suspended or blocked creator''s post: %', ids;
  end if;
  raise notice 'PASS: home reposts: muted, blocking, suspended, hidden or unfollowed reposters never introduce a post; deleted posts and muted, suspended or blocked creators stay out';
end $$;

-- A followed creator's post stays at its own time, once, with no attribution, however often it is reposted.
do $$
declare
  c text := pg_temp.d_card('all', '0b01');
begin
  if c is distinct from ('|0|' || (select created_at from social.posts where id = pg_temp.u('0b01'))) then
    raise exception 'FAIL: home reposts: a followed creator''s reposted post reads % (expected once, at its own time, no names)', c;
  end if;
  raise notice 'PASS: home reposts: a followed creator''s post reposted by A and B shows once at its own time; reposts never move or label it';
end $$;

-- ===========================================================================
-- 2. Stable across pages, refresh and filters.
do $$
declare
  whole uuid[] := pg_temp.d_ids('all', 50);
  by1 uuid[] := pg_temp.d_ids('all', 1);
  by2 uuid[] := pg_temp.d_ids('all', 2);
  again uuid[] := pg_temp.d_ids('all', 50);
  fol uuid[] := pg_temp.d_ids('following', 3);
begin
  if whole is distinct from by1 or whole is distinct from by2 or whole is distinct from again or whole is distinct from fol then
    raise exception 'FAIL: home reposts: the order differs across page sizes, refresh or Following: % / % / % / % / %', whole, by1, by2, again, fol;
  end if;
  if cardinality(whole) <> (select count(distinct x) from unnest(whole) x) then
    raise exception 'FAIL: home reposts: a post appears twice: %', whole;
  end if;
  if pg_temp.d_card('following', '0a01') is distinct from pg_temp.d_card('all', '0a01') then
    raise exception 'FAIL: home reposts: the card differs in Following';
  end if;
  raise notice 'PASS: home reposts: the same posts in the same order with pages of 1, 2 and 50, on refresh and in Following; no post twice';
end $$;

-- My Clique: C's own post, and X's post through C's repost, the same card; nothing else.
do $$
declare
  ids uuid[] := pg_temp.d_ids('clique', 1);
begin
  if ids is distinct from array[pg_temp.u('0a01'), pg_temp.u('0b03')] then
    raise exception 'FAIL: home reposts: My Clique shows % (expected X''s post reposted by C, at A''s first repost, then C''s older post)', ids;
  end if;
  if pg_temp.d_card('clique', '0a01') is distinct from pg_temp.d_card('all', '0a01') then
    raise exception 'FAIL: home reposts: the card differs in My Clique: % / %', pg_temp.d_card('clique', '0a01'), pg_temp.d_card('all', '0a01');
  end if;
  raise notice 'PASS: home reposts: My Clique shows the Clique''s posts and their reposts, the card reading and placed as in All';
end $$;

-- ===========================================================================
-- 3. A fourth followed reposter, E, updates the attribution without moving the card.
create temp table hfr_order as select pg_temp.d_ids('all', 50) as ids;
insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.u('0014'), pg_temp.u('0a01'), now());
do $$
declare
  at_a timestamptz := (select first_at from social.repost_firsts where reposter_id = pg_temp.u('0011') and post_id = pg_temp.u('0a01'));
begin
  if pg_temp.d_ids('all', 50) is distinct from (select ids from hfr_order) then
    raise exception 'FAIL: home reposts: E''s repost changed the order of D''s Home';
  end if;
  if pg_temp.d_card('all', '0a01') is distinct from ('hfr_0011,hfr_0012|4|' || at_a) then
    raise exception 'FAIL: home reposts: after E''s repost the card reads % (expected A and 3 others, same time)', pg_temp.d_card('all', '0a01');
  end if;
  raise notice 'PASS: home reposts: E reposts too: still one card, "A and 3 others", in the same place';
end $$;

-- A undoes: the card keeps its place, "B and 2 others". A redoes: still no move, "A and 3 others".
delete from social.reposts where reposter_id = pg_temp.u('0011') and post_id = pg_temp.u('0a01');
do $$
declare
  at_a timestamptz := (select first_at from social.repost_firsts where reposter_id = pg_temp.u('0011') and post_id = pg_temp.u('0a01'));
begin
  if pg_temp.d_card('all', '0a01') is distinct from ('hfr_0012,hfr_0013|3|' || at_a) then
    raise exception 'FAIL: home reposts: after A''s undo the card reads % (expected B and 2 others, at A''s first time)', pg_temp.d_card('all', '0a01');
  end if;
end $$;
insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.u('0011'), pg_temp.u('0a01'), now());
do $$
declare
  at_a timestamptz := (select first_at from social.repost_firsts where reposter_id = pg_temp.u('0011') and post_id = pg_temp.u('0a01'));
begin
  if pg_temp.d_card('all', '0a01') is distinct from ('hfr_0011,hfr_0012|4|' || at_a) then
    raise exception 'FAIL: home reposts: after A''s redo the card reads % (expected A and 3 others, never moved)', pg_temp.d_card('all', '0a01');
  end if;
  if pg_temp.d_ids('all', 50) is distinct from (select ids from hfr_order) then
    raise exception 'FAIL: home reposts: A''s undo and redo changed the order of D''s Home';
  end if;
  raise notice 'PASS: home reposts: A undoes and redoes: the card never moves (B and 2 others, then A and 3 others; the whole order unchanged)';
end $$;

drop table hfr_order;

-- The only reposter undoes: the post leaves Home; redone, it returns at its first time, never at the top.
delete from social.reposts where reposter_id = pg_temp.u('0012') and post_id = pg_temp.u('0a07');
do $$
begin
  if pg_temp.d_card('all', '0a07') is not null then
    raise exception 'FAIL: home reposts: an undone only repost still shows';
  end if;
end $$;
insert into social.reposts (reposter_id, post_id, created_at) values (pg_temp.u('0012'), pg_temp.u('0a07'), now());
do $$
begin
  if pg_temp.d_card('all', '0a07') is distinct from ('hfr_0012|1|' || (select first_at from social.repost_firsts where reposter_id = pg_temp.u('0012') and post_id = pg_temp.u('0a07')))
     or (pg_temp.d_ids('all', 50))[1] = pg_temp.u('0a07') then
    raise exception 'FAIL: home reposts: redone, the post reads % or went to the top', pg_temp.d_card('all', '0a07');
  end if;
  raise notice 'PASS: home reposts: the only reposter undoes (gone) and redoes: back at the first repost time, never at the top';
end $$;

-- ===========================================================================
-- 4. The coverage commitment: every eligible post by a followed member (live, creator visible, not muted) exactly once, at its
--    own time. The member's own posts are left out by design (UX-43), never counted as missing.
do $$
declare
  missing integer;
  twice integer;
begin
  create temp table hfr_rows on commit drop as select * from pg_temp.d_home('all', 7);
  select count(*) into missing
  from social.posts s
  where s.deleted_at is null
    and s.author_id <> pg_temp.u('0010')
    and exists (select 1 from social.follows f where f.follower_id = pg_temp.u('0010') and f.creator_id = s.author_id)
    and s.author_id not in (pg_temp.u('0015'), pg_temp.u('0016'), pg_temp.u('0017'))  -- muted, blocks D, suspended
    and (to_regclass('social.official_account') is null or not exists (select 1 from social.official_account o where o.user_id = s.author_id))
    and not exists (select 1 from hfr_rows h where h.post_id = s.id and h.at = s.created_at and h.cnt = 0);
  select count(*) into twice from (select post_id from hfr_rows group by post_id having count(*) > 1) t;
  if missing <> 0 or twice <> 0 then
    raise exception 'FAIL: home reposts: coverage: % followed posts missing or moved, % posts twice', missing, twice;
  end if;
  if (select count(*) from hfr_rows) <> (select count(*) from hfr_rows h where h.cnt = 0) + 2 then
    raise exception 'FAIL: home reposts: coverage: Home has rows beyond the followed posts and the two reposted posts';
  end if;
  raise notice 'PASS: home reposts: coverage: every eligible followed post appears exactly once at its own time; the rest are the two reposted posts; D''s own posts are left out by design';
end $$;

-- ===========================================================================
-- 4b. UX-43: never the member's own content. D's own original (0c01), D's own post reposted by A (followed) and by C
--     (Clique), and D's own reposts (of X's post 0a05, reposted otherwise only by Z, and of 0a01) surface nothing to D.
insert into social.posts (id, author_id, body, created_at) values (pg_temp.u('0c02'), pg_temp.u('0010'), 'Hfr D own post, reposted by A and C', now() - interval '2 hours');
create temp table hfr_before as select pg_temp.d_ids('all', 50) as all_ids, pg_temp.d_card('all', '0a01') as card;
insert into social.reposts (reposter_id, post_id, created_at) values
  (pg_temp.u('0011'), pg_temp.u('0c02'), now()),
  (pg_temp.u('0013'), pg_temp.u('0c02'), now()),
  (pg_temp.u('0010'), pg_temp.u('0a05'), now()),
  (pg_temp.u('0010'), pg_temp.u('0a01'), now());
do $$
declare
  f text;
  ids uuid[];
begin
  foreach f in array array['all', 'following', 'clique'] loop
    ids := pg_temp.d_ids(f, 50);
    if ids && array[pg_temp.u('0c01'), pg_temp.u('0c02')] then
      raise exception 'FAIL: home reposts: UX-43: D''s own post is on D''s Home (%): %', f, ids;
    end if;
    if ids && array[pg_temp.u('0a05')] then
      raise exception 'FAIL: home reposts: UX-43: D''s own repost surfaced X''s post to D (%)', f;
    end if;
  end loop;
  if pg_temp.d_ids('all', 50) is distinct from (select all_ids from hfr_before)
     or pg_temp.d_card('all', '0a01') is distinct from (select card from hfr_before) then
    raise exception 'FAIL: home reposts: UX-43: D''s own reposts changed D''s Home or a card''s attribution: % / %', pg_temp.d_card('all', '0a01'), (select card from hfr_before);
  end if;
  -- Followed originals and reposts stay in All and Following; Clique-only items in My Clique.
  foreach f in array array['all', 'following'] loop
    ids := pg_temp.d_ids(f, 50);
    if not (ids @> array[pg_temp.u('0b01'), pg_temp.u('0b02'), pg_temp.u('0b03'), pg_temp.u('0a01'), pg_temp.u('0a07')]) then
      raise exception 'FAIL: home reposts: UX-43: a followed original or a repost is missing from %: %', f, ids;
    end if;
  end loop;
  ids := pg_temp.d_ids('clique', 50);
  if ids is distinct from array[pg_temp.u('0a01'), pg_temp.u('0b03')] then
    raise exception 'FAIL: home reposts: UX-43: My Clique shows % (expected only the Clique''s post and the Clique''s repost)', ids;
  end if;
  raise notice 'PASS: home reposts: UX-43: D''s own originals (also when A or C reposts them) are on none of D''s Home views, D''s own reposts surface nothing and name no one; followed originals and reposts stay in All and Following, Clique items in My Clique, each once';
end $$;
-- The other members still get D's post through A's repost (it is only D's own Home that leaves it out).
insert into social.follows (follower_id, creator_id)
select pg_temp.u('0012'), pg_temp.u('0011') where not exists (select 1 from social.follows where follower_id = pg_temp.u('0012') and creator_id = pg_temp.u('0011'));
begin;
select pg_temp.as_member('0012');
set local role authenticated;
do $$
begin
  if (select count(*) from public.app_home_feed_page('all', null, null, 50) h where h.id = pg_temp.u('0c02') and h.reposted_by_id = pg_temp.u('0011')) <> 1 then
    raise exception 'FAIL: home reposts: UX-43: B (follows A) does not see D''s post through A''s repost';
  end if;
  raise notice 'PASS: home reposts: UX-43: another follower of A still sees D''s post through A''s repost, once';
end $$;
commit;
delete from social.follows where follower_id = pg_temp.u('0012') and creator_id = pg_temp.u('0011');
delete from social.reposts where post_id = pg_temp.u('0c02') or (reposter_id = pg_temp.u('0010') and post_id in (pg_temp.u('0a05'), pg_temp.u('0a01')));
update social.posts set deleted_at = now() where id = pg_temp.u('0c02');
drop table hfr_before;

-- ===========================================================================
-- 5. D later follows X: X's post shows once, at its own time, with no attribution.
insert into social.follows (follower_id, creator_id) values (pg_temp.u('0010'), pg_temp.u('0020'));
do $$
declare
  ids uuid[] := pg_temp.d_ids('all', 3);
begin
  if pg_temp.d_card('all', '0a01') is distinct from ('|0|' || (select created_at from social.posts where id = pg_temp.u('0a01')))
     or (select count(*) from unnest(ids) x where x = pg_temp.u('0a01')) <> 1 then
    raise exception 'FAIL: home reposts: after following X, X''s post reads % (expected once, at its own time)', pg_temp.d_card('all', '0a01');
  end if;
  raise notice 'PASS: home reposts: D follows X: X''s post shows once, at its own time, as a followed post';
end $$;
delete from social.follows where follower_id = pg_temp.u('0010') and creator_id = pg_temp.u('0020');

-- Official posts (where the held 20261225000000 is applied and an official account exists) never reach Home.
do $$
declare
  off uuid;
begin
  if to_regclass('social.official_account') is null then
    raise notice 'PASS: home reposts: no official account table here (held migration not applied)';
    return;
  end if;
  execute 'select user_id from social.official_account' into off;
  if off is null then
    raise notice 'PASS: home reposts: no official account set up here';
    return;
  end if;
  insert into social.follows (follower_id, creator_id) values (pg_temp.u('0010'), off) on conflict do nothing;
  insert into social.posts (id, author_id, body, created_at) values (pg_temp.u('0d01'), off, 'Hfr official post', now());
  insert into social.reposts (reposter_id, post_id) values (pg_temp.u('0011'), pg_temp.u('0d01'));
  if pg_temp.d_card('all', '0d01') is not null then
    raise exception 'FAIL: home reposts: an official post reached Home';
  end if;
  delete from social.reposts where post_id = pg_temp.u('0d01');
  raise notice 'PASS: home reposts: official posts stay in their own slot, never Home (followed or reposted)';
end $$;

-- Invalid filters and cursors, visitors.
begin;
select pg_temp.as_member('0010');
set local role authenticated;
do $$
begin
  if pg_temp.err($q$select count(*) from public.app_home_feed_page('everyone')$q$) !~ 'invalid_filter'
     or pg_temp.err($q$select count(*) from public.app_home_feed_page('all', now(), null)$q$) !~ 'invalid_cursor' then
    raise exception 'FAIL: home reposts: a bad filter or half a cursor was accepted';
  end if;
end $$;
commit;
do $$
begin
  if has_function_privilege('anon', 'public.app_home_feed_page(text, timestamptz, uuid, integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.app_home_feed_page(text, timestamptz, uuid, integer)', 'EXECUTE') then
    raise exception 'FAIL: home reposts: visitors can read Home, or members can''t';
  end if;
  raise notice 'PASS: home reposts: bad filters and half cursors are refused; members only';
end $$;

-- ===========================================================================
-- 6. Visitor Reposts: own always; another member's only while profile_reposts is on.
create function pg_temp.shares_as(m text, of text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_member(m);
  set local role authenticated;
  v := coalesce(pg_temp.err(format('select 1 from public.app_member_shares_page(%L, null, 50)', pg_temp.u(of))),
                (select coalesce(string_agg(s.id::text, ',' order by s.shared_at desc, s.id desc), '') from public.app_member_shares_page(pg_temp.u(of), null, 50) s));
  reset role;
  return v;
end;
$$;
do $$
begin
  if pg_temp.shares_as('0010', '0011') !~ 'not_found' then
    raise exception 'FAIL: visitor reposts: switch off, D read A''s Reposts';
  end if;
  if pg_temp.shares_as('0011', '0011') is distinct from (select string_agg(r.post_id::text, ',' order by r.created_at desc, r.post_id desc) from social.reposts r
                                                         join social.posts s on s.id = r.post_id and s.deleted_at is null
                                                         where r.reposter_id = pg_temp.u('0011')) then
    raise exception 'FAIL: visitor reposts: A''s own list is %', pg_temp.shares_as('0011', '0011');
  end if;
  if (public.app_features() ->> 'profile_reposts') is null then
    raise exception 'FAIL: visitor reposts: app_features has no profile_reposts';
  end if;
  raise notice 'PASS: visitor reposts: switch off: another member''s Reposts are not_found; your own list as before; app_features reports the switch';
end $$;

-- The founder turns it on (rolled back: the switch history is append-only).
begin;
select pg_temp.as_member('0010');
set local role authenticated;
do $$
begin
  if pg_temp.err($q$select public.app_founder_set_switch('profile_reposts', true, 'not the founder')$q$) !~ 'not_founder' then
    raise exception 'FAIL: visitor reposts: a member who is not the founder turned the switch on';
  end if;
end $$;
reset role;
select pg_temp.as_member('0001');
set local role authenticated;
select public.app_founder_set_switch('profile_reposts', true, 'privacy notice v1.1 published and required');
do $$
begin
  if not (public.app_features() ->> 'profile_reposts')::boolean then
    raise exception 'FAIL: visitor reposts: app_features does not report the switch on';
  end if;
end $$;
reset role;
do $$
declare
  a_list text := pg_temp.shares_as('0010', '0011');
begin
  -- A's active reposts D may see: X one (redone), Y one; not X six (deleted) or Q one (D blocked Q).
  if a_list is distinct from (pg_temp.u('0a01')::text || ',' || pg_temp.u('0b01')::text) then
    raise exception 'FAIL: visitor reposts: switch on, D sees A''s Reposts as % (expected X one and Y one only)', a_list;
  end if;
  if pg_temp.shares_as('0011', '0011') !~ pg_temp.u('0a08')::text then
    raise exception 'FAIL: visitor reposts: A''s own list lost a post only D can''t see';
  end if;
  -- K blocks D, S is suspended, H is hidden: not_found. D blocked Q: not_found the other way.
  if pg_temp.shares_as('0010', '0016') !~ 'not_found' or pg_temp.shares_as('0016', '0010') !~ 'not_found'
     or pg_temp.shares_as('0010', '0017') !~ 'not_found' or pg_temp.shares_as('0010', '0018') !~ 'not_found'
     or pg_temp.shares_as('0010', '0022') !~ 'not_found' or pg_temp.shares_as('0022', '0010') !~ 'not_found' then
    raise exception 'FAIL: visitor reposts: a blocked (either way), suspended or hidden member''s Reposts were readable';
  end if;
  -- Undo removes the row at once.
  delete from social.reposts where reposter_id = pg_temp.u('0011') and post_id = pg_temp.u('0b01');
  if pg_temp.shares_as('0010', '0011') is distinct from pg_temp.u('0a01')::text then
    raise exception 'FAIL: visitor reposts: an undone repost is still listed';
  end if;
  raise notice 'PASS: visitor reposts: switch on: a visitor sees the member''s active reposts of posts they may see; blocked either way, suspended or hidden members are not_found; undo removes the row';
end $$;
select pg_temp.as_member('0001');
set local role authenticated;
select public.app_founder_set_switch('profile_reposts', false, 'paused');
reset role;
do $$
begin
  if pg_temp.shares_as('0010', '0011') !~ 'not_found' then
    raise exception 'FAIL: visitor reposts: switched off again, still readable';
  end if;
  if (select count(*) from ops.feature_switch_events where feature = 'profile_reposts' and changed_by = 'founder:' || pg_temp.u('0001')::text) <> 2 then
    raise exception 'FAIL: visitor reposts: the founder''s changes were not recorded';
  end if;
  raise notice 'PASS: visitor reposts: only the founder turns the switch on or off, with a recorded reason; off again, visitors are refused at once';
end $$;
rollback;
update ops.member_launch_settings set founder_user_id = (select founder_user_id from hfr_founder) where id;
drop table hfr_founder;

do $$
begin
  if (select enabled from ops.feature_switches where feature = 'profile_reposts') is distinct from false
     or exists (select 1 from ops.feature_switch_events where feature = 'profile_reposts') then
    raise exception 'FAIL: visitor reposts: the test left the switch changed';
  end if;
end $$;
