-- TEST ONLY (throwaway databases). Moderator-hidden content never reaches
-- Discovery (SP-GAM-003 Production release, item 7). A post a moderator hides
-- through the real report and hide functions disappears from For you, from
-- Topics, from post search, and from people search by the topics of live
-- posts; the creator's other live post stays, so nothing else is filtered.
--
--   V = ...0001 the viewer (interested in Food & cooking; follows nobody)
--   C = ...0002 a creator V doesn't follow: one Food post that stays, one Food
--               post and one Gaming post that a moderator hides
--   M = ...0003 a moderator
\set ON_ERROR_STOP on

set role supabase_auth_admin;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
select ('00000000-0000-4000-8000-dc0a1420' || n)::uuid, 'dhx-' || n || '@example.test', now(), '{}'
from unnest(array['0001', '0002', '0003']) n;
reset role;
update public.profiles p set username = v.u, display_name = v.d
from (values ('0001', 'dhx_viewer', 'Dhx Viewer'), ('0002', 'dhx_creator', 'Dhx Creator'), ('0003', 'dhx_moderator', 'Dhx Moderator')) v(n, u, d)
where p.id = ('00000000-0000-4000-8000-dc0a1420' || v.n)::uuid;
select ops.grant_member_access(('00000000-0000-4000-8000-dc0a1420' || n)::uuid, 'fan', 'dhx-test')
from unnest(array['0001', '0002', '0003']) n;
select ops.grant_moderator('00000000-0000-4000-8000-dc0a14200003', 'founder', 'hidden content test');
insert into social.member_topics (user_id, topic) values ('00000000-0000-4000-8000-dc0a14200001', 'food');
insert into social.posts (id, author_id, body, topic) values
  ('00000000-0000-4000-8000-dc0a1420aa01', '00000000-0000-4000-8000-dc0a14200002', 'Dhx slow roasted tomatoes that stay', 'food'),
  ('00000000-0000-4000-8000-dc0a1420aa02', '00000000-0000-4000-8000-dc0a14200002', 'Dhx brown butter cookies to be hidden', 'food'),
  ('00000000-0000-4000-8000-dc0a1420aa03', '00000000-0000-4000-8000-dc0a14200002', 'Dhx speedrun notes to be hidden', 'gaming');

-- Where a post appears in Discovery for the signed-in member.
create function pg_temp.dhx_seen(p_post uuid, p_topic text, p_words text)
returns text[]
language plpgsql
as $$
declare
  seen text[] := '{}';
begin
  if exists (select 1 from public.app_discover_content(null, 50) d where d.id = p_post) then seen := seen || 'for_you'::text; end if;
  if exists (select 1 from public.app_discover_content(p_topic, 50) d where d.id = p_post) then seen := seen || 'topics'::text; end if;
  if exists (select 1 from public.app_search_posts(p_words, 50) d where d.id = p_post) then seen := seen || 'search'::text; end if;
  return seen;
end;
$$;
grant execute on function pg_temp.dhx_seen(uuid, text, text) to authenticated;

-- 1. Before moderation: every post is in Discovery (so the test can see a removal).
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-dc0a14200001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if pg_temp.dhx_seen('00000000-0000-4000-8000-dc0a1420aa02', 'food', 'brown butter cookies') <> array['for_you', 'topics', 'search'] then
    raise exception 'FAIL: before hiding, the Food post is not in For you, Topics and search: %',
      pg_temp.dhx_seen('00000000-0000-4000-8000-dc0a1420aa02', 'food', 'brown butter cookies');
  end if;
  if not exists (select 1 from public.app_discover_content('gaming', 50) d where d.id = '00000000-0000-4000-8000-dc0a1420aa03') then
    raise exception 'FAIL: before hiding, the Gaming post is not under Topics';
  end if;
  if not exists (select 1 from public.app_discover_people('gaming', null, 50) p where p.id = '00000000-0000-4000-8000-dc0a14200002') then
    raise exception 'FAIL: before hiding, people search by a live post''s topic does not find the creator';
  end if;
  perform public.app_report('post', '00000000-0000-4000-8000-dc0a1420aa02', 'spam');
  perform public.app_report('post', '00000000-0000-4000-8000-dc0a1420aa03', 'spam');
  raise notice 'PASS: hidden content: before moderation the posts are in For you, Topics, search and people search; V reports two';
end $$;
commit;

-- 2. The moderator hides both reported posts (the report ids are read first,
-- as the moderation queue would show them).
create temp table dhx_reports as
  select id from ops.content_reports
  where target_id in ('00000000-0000-4000-8000-dc0a1420aa02', '00000000-0000-4000-8000-dc0a1420aa03') and status = 'open';
grant select on dhx_reports to authenticated;
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-dc0a14200003","role":"authenticated"}', true);
set local role authenticated;
select public.app_mod_hide(r.id, 'hidden content test') from dhx_reports r;
commit;

-- 3. After moderation: hidden posts are nowhere in Discovery; the other post stays.
begin;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-dc0a14200001","role":"authenticated"}', true);
set local role authenticated;
do $$
begin
  if cardinality(pg_temp.dhx_seen('00000000-0000-4000-8000-dc0a1420aa02', 'food', 'brown butter cookies')) <> 0 then
    raise exception 'FAIL: a hidden post still appears in: %', pg_temp.dhx_seen('00000000-0000-4000-8000-dc0a1420aa02', 'food', 'brown butter cookies');
  end if;
  if cardinality(pg_temp.dhx_seen('00000000-0000-4000-8000-dc0a1420aa03', 'gaming', 'speedrun notes')) <> 0 then
    raise exception 'FAIL: the hidden Gaming post still appears in: %', pg_temp.dhx_seen('00000000-0000-4000-8000-dc0a1420aa03', 'gaming', 'speedrun notes');
  end if;
  if exists (select 1 from public.app_discover_people('gaming', null, 50) p where p.id = '00000000-0000-4000-8000-dc0a14200002') then
    raise exception 'FAIL: people search still finds the creator by the topic of a hidden post';
  end if;
  if pg_temp.dhx_seen('00000000-0000-4000-8000-dc0a1420aa01', 'food', 'slow roasted tomatoes') <> array['for_you', 'topics', 'search'] then
    raise exception 'FAIL: the creator''s live post was filtered too: %', pg_temp.dhx_seen('00000000-0000-4000-8000-dc0a1420aa01', 'food', 'slow roasted tomatoes');
  end if;
  raise notice 'PASS: hidden content: moderator-hidden posts leave For you, Topics, post search and people search by post topic; the creator''s live post stays';
end $$;
commit;

-- 4. Hidden stays hidden: a hidden post is a deleted post, members can't
-- change posts directly (only through functions, which unhide by clearing
-- hidden_at and deleted_at together), so nothing makes a hidden post live.
-- Note: posts_hidden_is_deleted passes when deleted_at is null (a check
-- constraint accepts null), so only these privileges and the unhide
-- functions keep the pair together; direct owner SQL is outside this.
do $$
begin
  -- This file's hidden posts (other test files write fixtures directly, as the owner).
  if exists (select 1 from social.posts where author_id = '00000000-0000-4000-8000-dc0a14200002'
                                          and hidden_at is not null and deleted_at is distinct from hidden_at) then
    raise exception 'FAIL: a hidden post is not deleted';
  end if;
  if has_table_privilege('authenticated', 'social.posts', 'UPDATE') or has_table_privilege('anon', 'social.posts', 'UPDATE')
     or has_column_privilege('authenticated', 'social.posts', 'deleted_at', 'UPDATE') then
    raise exception 'FAIL: members can update posts directly';
  end if;
  -- Every statement in a function that makes a post live again also clears hidden_at.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             cross join lateral regexp_matches(p.prosrc, 'update social\.posts set[^;]*;', 'g') m(stmt)
             where n.nspname in ('public', 'ops', 'social')
               and m.stmt[1] ~ 'deleted_at = null' and m.stmt[1] !~ 'hidden_at = null') then
    raise exception 'FAIL: a function makes posts live without clearing hidden_at';
  end if;
  raise notice 'PASS: hidden content: a hidden post can''t become live except by an unhide that clears both (no direct member updates)';
end $$;
