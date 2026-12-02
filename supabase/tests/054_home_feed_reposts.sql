-- Staging-safe, read-only: SP-UX-002 migration M4 (20261231700000). Home is
-- one card per original post (app_home_feed_page: followed posts at their
-- own time, never the member's own posts or reposts (UX-43); reposts introduce other creators' posts at the earliest
-- first repost by someone followed, attribution limited to reposters the
-- member may see); visitor Reposts behind the profile_reposts switch (its
-- state is reported, not required). Catalog reads only. Skipped until applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_home_feed_page(text, timestamp with time zone, uuid, integer)') is not null as home_feed_applied \gset
\if :home_feed_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := to_regprocedure('public.app_home_feed_page(text, timestamp with time zone, uuid, integer)');
  sh regprocedure := to_regprocedure('public.app_member_shares_page(uuid, timestamp with time zone, integer)');
  fe regprocedure := to_regprocedure('public.app_features()');
  fl regprocedure;
  src text;
begin
  -- Home: the shape, members only, owner-run with an empty search path.
  if pg_get_function_result(f) <> 'TABLE(id uuid, author_id uuid, author_username text, author_display_name text, body text, created_at timestamp with time zone, like_count bigint, comment_count bigint, liked_by_me boolean, author_in_my_clique boolean, is_mine boolean, media jsonb, activity_at timestamp with time zone, reposted_by_id uuid, reposted_by_username text, reposted_by_display_name text, reposters jsonb, reposter_count integer)' then
    bad := bad || 'app_home_feed_page: the answer''s shape changed'::text;
  end if;
  if not (select prosecdef from pg_proc where oid = f)
     or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f), '{}'))
             or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f), '{}')))
     or (select provolatile from pg_proc where oid = f) <> 's'
     or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
    bad := bad || 'app_home_feed_page: not a stable owner-run function with an empty search path, or callable by visitors, or not by members'::text;
  end if;
  src := (select prosrc from pg_proc where oid = f);
  -- The rules: the caller, the filters, the cursor, the stable anchor, eligible reposters, visibility, mutes, deletion, official posts.
  if position('social.current_member()' in src) = 0
     or position('v_filter not in (''all'', ''following'', ''clique'')' in src) = 0
     or position('(i.at, i.post_id) < (p_before_at, p_before_id)' in src) = 0
     or position('order by i.at desc, i.post_id desc' in src) = 0
     or position('pg_catalog.min(rf.first_at)' in src) = 0
     or position('social.repost_firsts rf' in src) = 0
     or position('where i.active' in src) = 0
     or position('social.visible_members' in src) = 0
     or position('d.hidden_at is not null' in src) = 0
     or position('social.mutes mu' in src) = 0
     or position('s.deleted_at is null' in src) = 0
     or position('s.author_id <> v_uid' in src) = 0
     or position('f.creator_id <> v_uid' in src) = 0
     or position('s.author_id = v_uid or' in src) > 0
     or position('official_account' in src) = 0
     or position('a.n <= 2' in src) = 0 then
    bad := bad || 'app_home_feed_page: a rule is missing (filters, cursor, first-repost anchor, eligible reposters, visibility, mutes, deletion, never the member''s own posts or reposts, official posts, two names)'::text;
  end if;
  -- UX-44: Followers / Following, behind follow_lists_public for other members' lists; no Clique, support or score field.
  fl := to_regprocedure('public.app_member_follow_list(uuid, text, text, timestamp with time zone, integer)');
  if fl is null then
    bad := bad || 'app_member_follow_list is missing'::text;
  else
    if pg_get_function_result(fl) <> 'TABLE(id uuid, username text, display_name text, followed_at timestamp with time zone, followed_by_me boolean)'
       or not (select prosecdef from pg_proc where oid = fl)
       or has_function_privilege('anon', fl, 'EXECUTE') or not has_function_privilege('authenticated', fl, 'EXECUTE') then
      bad := bad || 'app_member_follow_list: columns, security definer or grants differ'::text;
    end if;
    if position('ops.feature_on(''follow_lists_public'')' in (select prosrc from pg_proc where oid = fl)) = 0
       or position('social.visible_members' in (select prosrc from pg_proc where oid = fl)) = 0
       or position('d.hidden_at is not null' in (select prosrc from pg_proc where oid = fl)) = 0
       or position('b.blocker_id = p_member' in (select prosrc from pg_proc where oid = fl)) = 0
       or (select prosrc from pg_proc where oid = fl) ~* '(insert|update|delete)\s|clique|support|score' then
      bad := bad || 'app_member_follow_list: a rule is missing (switch, visibility, hidden, owner blocks) or it writes or reads Clique, support or score data'::text;
    end if;
  end if;
  if not exists (select 1 from ops.feature_switches where feature = 'follow_lists_public') then
    bad := bad || 'the follow_lists_public switch is missing'::text;
  end if;
  -- Read-only: nothing economic, nothing written.
  if src ~* '(insert|update|delete)\s' or position('sim.' in src) > 0 or position('ads.' in src) > 0 then
    bad := bad || 'app_home_feed_page: writes or reads points or advertising'::text;
  end if;
  -- app_feed_items_page (held 20261225000000 replaces it) is untouched by M4: Production's body has no reposters column.
  if to_regprocedure('public.app_feed_items_page(timestamp with time zone, uuid, integer, text)') is null
     or position('reposters' in pg_get_function_result('public.app_feed_items_page(timestamp with time zone, uuid, integer, text)'::regprocedure)) > 0 then
    bad := bad || 'app_feed_items_page is missing or was changed by M4'::text;
  end if;
  -- Visitor Reposts: own always; another member's only behind the switch, visible, not hidden.
  if not exists (select 1 from ops.feature_switches where feature = 'profile_reposts') then
    bad := bad || 'the profile_reposts switch is missing'::text;
  end if;
  src := (select prosrc from pg_proc where oid = sh);
  if position('p_member <> v_uid' in src) = 0 or position('ops.feature_on(''profile_reposts'')' in src) = 0
     or position('social.visible_members vm where vm.id = p_member' in src) = 0 or position('d.hidden_at is not null' in src) = 0
     or position('r.reposter_id = p_member' in src) = 0 or position('s.deleted_at is null' in src) = 0
     or position('join social.visible_members p on p.id = s.author_id' in src) = 0 then
    bad := bad || 'app_member_shares_page: another member''s list without the switch, visibility or the hidden-profile rule, or rows without deletion or creator visibility'::text;
  end if;
  if has_function_privilege('anon', sh, 'EXECUTE') or not has_function_privilege('authenticated', sh, 'EXECUTE') then
    bad := bad || 'app_member_shares_page: callable by visitors, or not by members'::text;
  end if;
  if position('''profile_reposts'', ops.feature_on(''profile_reposts'')' in (select prosrc from pg_proc where oid = fe)) = 0
     or has_function_privilege('anon', fe, 'EXECUTE') then
    bad := bad || 'app_features: profile_reposts missing, or callable by visitors'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE')
     or has_function_privilege('authenticated', 'ops.feature_on(text)', 'EXECUTE')
     or has_table_privilege('authenticated', 'social.repost_firsts', 'SELECT,INSERT,UPDATE,DELETE') then
    bad := bad || 'members can read or change switches or the first-repost record directly'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: home feed and visitor reposts rules: %', bad;
  end if;
  raise notice 'PASS: home feed and visitor reposts rules: one card per original post, followed posts at their own time and never the member''s own posts or reposts (UX-43), reposted posts at the earliest followed first repost, reposters the member may see, read-only; app_feed_items_page untouched; another member''s Reposts only while profile_reposts is on (now %), visible and not hidden; Followers / Following lists (UX-44), others'' only while follow_lists_public is on (now %)',
    case when (select enabled from ops.feature_switches where feature = 'profile_reposts') then 'on' else 'off' end,
    case when (select enabled from ops.feature_switches where feature = 'follow_lists_public') then 'on' else 'off' end;
end $$;

\else
\echo 'Skipped 054_home_feed_reposts.sql: 20261231700000 is not applied here.'
\endif
