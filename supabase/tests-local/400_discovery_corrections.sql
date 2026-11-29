-- TEST ONLY (throwaway databases). Discover corrections (20261231000000,
-- SP-GAM-002 section 10): people search finds members by what they have made
-- public (bio, why follow, what they post about, the topics of their live
-- posts), never by their interests, and hidden details stay hidden.
--
--   V = ...0001 the viewer
--   N = ...0002 just registered: no posts, a bio, posts about Fitness, interested in Travel
--   P = ...0003 one live Food & cooking post, nothing else
--   H = ...0004 the same bio and posting topic as N, details hidden by a moderator
--   I = ...0005 interested in Fitness only (no bio, no posts, no posting topics)
--   D = ...0006 one Gaming post, deleted
--   F = ...0007 "fitness" in their username
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-dc0a1231' || n)::uuid, 'dcx-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007']) n;
reset role;
update public.profiles p set username = v.u, display_name = v.d
from (values ('0001', 'dcx_viewer', 'Dcx Viewer'), ('0002', 'dcx_newbie', 'Dcx Newbie'), ('0003', 'dcx_cook', 'Dcx Roaster'),
             ('0004', 'dcx_hidden', 'Dcx Hidden'), ('0005', 'dcx_interest', 'Dcx Interest'), ('0006', 'dcx_deleted', 'Dcx Deleted'),
             ('0007', 'dcx_fitnessfan', 'Dcx Fan')) v(n, u, d)
where p.id = ('00000000-0000-4000-8000-dc0a1231' || v.n)::uuid;
select ops.grant_member_access(('00000000-0000-4000-8000-dc0a1231' || n)::uuid, 'fan', 'dcx-test')
from unnest(array['0001', '0002', '0003', '0004', '0005', '0006', '0007']) n;

create function pg_temp.x(n text) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-dc0a1231' || n)::uuid $$;
grant execute on function pg_temp.x(text) to authenticated, anon;
-- Who a search finds among this file's members, in the server's order.
create function pg_temp.found(q text, t text default null) returns text language sql stable as $$
  select coalesce(string_agg(r.username, ',' order by r.n), '')
  from (select d.username, row_number() over () as n from public.app_discover_people(q, t, 50) d) r
  where r.username like 'dcx\_%' $$;
grant execute on function pg_temp.found(text, text) to authenticated;

insert into social.profile_details (user_id, bio, follow_reason, onboarded_at) values
  (pg_temp.x('0002'), 'Weekend runner & marathon trainer.', 'Plans for busy parents', now());
insert into social.profile_details (user_id, bio, follow_reason, onboarded_at, hidden_at) values
  (pg_temp.x('0004'), 'Weekend runner & marathon trainer.', 'Plans for busy parents', now(), now());
insert into social.creator_topics (user_id, topic) values (pg_temp.x('0002'), 'fitness'), (pg_temp.x('0004'), 'fitness');
insert into social.member_topics (user_id, topic) values (pg_temp.x('0002'), 'travel'), (pg_temp.x('0005'), 'fitness');
insert into social.posts (id, author_id, body, topic, created_at) values
  (pg_temp.x('1003'), pg_temp.x('0003'), 'Sunday roast, step by step', 'food', now() - interval '1 hour'),
  (pg_temp.x('1006'), pg_temp.x('0006'), 'A speedrun, gone now', 'gaming', now() - interval '1 hour');
update social.posts set deleted_at = now() where id = pg_temp.x('1006');

begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-dc0a12310001","role":"authenticated"}', true);
set local role authenticated;
do $$
declare got text;
begin
  -- 1. A new member, no posts, is found by a word of their public bio or why follow.
  if pg_temp.found('marathon') <> 'dcx_newbie' or pg_temp.found('Runner') <> 'dcx_newbie' or pg_temp.found('run') <> 'dcx_newbie'
     or pg_temp.found('busy parents') <> 'dcx_newbie' then
    raise exception 'FAIL: a new member should be found by their bio and why follow (and hidden details never): marathon %, runner %, run %, busy parents %',
      pg_temp.found('marathon'), pg_temp.found('Runner'), pg_temp.found('run'), pg_temp.found('busy parents');
  end if;
  -- Only a word or its start, three letters at least: no fragments, no two-letter noise.
  if pg_temp.found('arathon') <> '' or pg_temp.found('ma') <> '' then
    raise exception 'FAIL: bio search should match a word start of three letters or more: arathon %, ma %', pg_temp.found('arathon'), pg_temp.found('ma');
  end if;
  raise notice 'PASS: a new member with no posts is found by a word of their bio or why follow; fragments and two letters are not';

  -- 2. By what they post about, in the words people use; a name match comes first.
  got := pg_temp.found('fitness');
  if got <> 'dcx_fitnessfan,dcx_newbie' then
    raise exception 'FAIL: "fitness" should find the name match first, then the member who posts about it (not interests, not hidden): %', got;
  end if;
  if pg_temp.found('Fitness tips') <> 'dcx_newbie' or pg_temp.found('FITNESS') <> 'dcx_fitnessfan,dcx_newbie' then
    raise exception 'FAIL: a posting topic should match in any case and among other words: % / %', pg_temp.found('Fitness tips'), pg_temp.found('FITNESS');
  end if;
  raise notice 'PASS: a member is found by what they post about, in any case and among other words, name matches first';

  -- 3. By the topics of their own live posts; a deleted post finds nobody.
  if pg_temp.found('cook') <> 'dcx_cook' or pg_temp.found('food and cooking') <> 'dcx_cook' or pg_temp.found('Food & cooking') <> 'dcx_cook' then
    raise exception 'FAIL: a member should be found by the topic of their live post: cook %, food and cooking %, Food & cooking %',
      pg_temp.found('cook'), pg_temp.found('food and cooking'), pg_temp.found('Food & cooking');
  end if;
  if pg_temp.found('gaming') <> '' then
    raise exception 'FAIL: a deleted post''s topic should find nobody: %', pg_temp.found('gaming');
  end if;
  raise notice 'PASS: a member is found by the topics of their live posts; deleted posts count for nothing';

  -- 4. Never by interests (private personalization): N is interested in Travel, I in Fitness.
  if pg_temp.found('travel') <> '' or position('dcx_interest' in pg_temp.found('fitness')) > 0 then
    raise exception 'FAIL: a search must never match interests: travel %, fitness %', pg_temp.found('travel'), pg_temp.found('fitness');
  end if;
  raise notice 'PASS: a search never matches a member''s interests';

  -- 5. Hidden details hide the bio and posting topics from the search, as everywhere.
  if position('dcx_hidden' in pg_temp.found('marathon') || pg_temp.found('fitness') || pg_temp.found('busy')) > 0 then
    raise exception 'FAIL: hidden details must not be searchable';
  end if;
  if pg_temp.found('dcx_hidden') <> 'dcx_hidden' then
    raise exception 'FAIL: a member with hidden details is still found by name';
  end if;
  raise notice 'PASS: hidden profile details are never searched; the member is still found by name';

  -- 6. Unchanged: names, browsing by interest, the list without a search, the columns.
  if pg_temp.found('dcx_') <> 'dcx_cook,dcx_deleted,dcx_fitnessfan,dcx_hidden,dcx_interest,dcx_newbie'
     or pg_temp.found('Dcx Roaster') <> 'dcx_cook' then
    raise exception 'FAIL: name search changed: % / %', pg_temp.found('dcx_'), pg_temp.found('Dcx Roaster');
  end if;
  if pg_temp.found(null, 'fitness') <> 'dcx_interest' or pg_temp.found(null, 'travel') <> 'dcx_newbie' then
    raise exception 'FAIL: browsing by interest changed: fitness %, travel %', pg_temp.found(null, 'fitness'), pg_temp.found(null, 'travel');
  end if;
  if exists (select 1 from public.app_discover_people(null, null, 50) where id = pg_temp.x('0001'))
     or (select count(*) from public.app_discover_people(null, null, 50)) = 0 then
    raise exception 'FAIL: without a search, other visible members (never the viewer) should be listed';
  end if;
  if (select bio from public.app_discover_people('marathon', null, 50) where id = pg_temp.x('0002')) <> 'Weekend runner & marathon trainer.' then
    raise exception 'FAIL: the row should carry the bio as before';
  end if;
  raise notice 'PASS: name search, browsing by interest, the list without a search and the columns are as before';
end $$;
commit;

-- 7. Same privileges: members only.
do $$
begin
  if has_function_privilege('anon', 'public.app_discover_people(text, text, integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.app_discover_people(text, text, integer)', 'EXECUTE')
     or not (select prosecdef from pg_proc where oid = 'public.app_discover_people(text, text, integer)'::regprocedure)
     or (select proconfig from pg_proc where oid = 'public.app_discover_people(text, text, integer)'::regprocedure) <> array['search_path=""'] then
    raise exception 'FAIL: app_discover_people should stay members only, security definer, empty search path';
  end if;
  raise notice 'PASS: people search keeps its privileges: members only, security definer, empty search path';
end $$;
