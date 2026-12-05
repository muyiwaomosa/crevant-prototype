-- Staging-safe, read-only: the SP-UX-001 baseline (20261231400000): member
-- milestones, the Shared list, progressive Discovery and aggregate post
-- insights. Catalog reads only. Skipped until applied.

\set ON_ERROR_STOP on
select to_regclass('social.member_milestones') is not null as ux_baseline_applied \gset
\if :ux_baseline_applied

do $$
declare
  bad text[] := '{}';
  f text;
  r text;
  src text;
begin
  -- The milestones table: private, row level security on, no policies, no member or visitor privileges.
  if not (select relrowsecurity from pg_class where oid = 'social.member_milestones'::regclass)
     or exists (select 1 from pg_policies where schemaname = 'social' and tablename = 'member_milestones') then
    bad := bad || 'social.member_milestones: row level security off or a policy exists'::text;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'social.member_milestones', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
      bad := bad || (r || ' has privileges on social.member_milestones');
    end if;
  end loop;
  -- Removed with the account.
  if not exists (select 1 from pg_constraint where conrelid = 'social.member_milestones'::regclass and contype = 'f'
                 and confrelid = 'auth.users'::regclass and confdeltype = 'c') then
    bad := bad || 'social.member_milestones is not removed with the account'::text;
  end if;
  -- Every new member function: owner-run, empty search path, signed-in members only.
  foreach f in array array['public.app_my_milestones()', 'public.app_mark_milestone(text)',
                           'public.app_member_shares_page(uuid, timestamp with time zone, integer)', 'public.app_feed_resurfaced(integer)',
                           'public.app_discover_feed(text, integer)', 'public.app_discover_empty_reason()',
                           'public.app_post_insights(uuid)', 'public.app_my_audience_summary(integer)'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
      continue;
    end if;
    if not (select prosecdef from pg_proc where oid = to_regprocedure(f))
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = to_regprocedure(f)), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = to_regprocedure(f)), '{}'))) then
      bad := bad || (f || ' must run as its owner with an empty search path');
    end if;
    if has_function_privilege('anon', to_regprocedure(f), 'EXECUTE') or not has_function_privilege('authenticated', to_regprocedure(f), 'EXECUTE') then
      bad := bad || (f || ' is callable by visitors, or not by members');
    end if;
    src := (select prosrc from pg_proc where oid = to_regprocedure(f));
    if f in ('public.app_my_milestones()', 'public.app_mark_milestone(text)') then
      -- Before setup (incomplete profile), but never before the required documents are accepted.
      if position('social.current_access()' in src) = 0 or position('ops.policies_outstanding(v_uid)' in src) = 0
         or position('policies_not_accepted' in src) = 0 or position('social.current_member' in src) > 0 then
        bad := bad || (f || ' does not check membership and document acceptance');
      end if;
    elsif position('social.current_member()' in src) = 0 then
      bad := bad || (f || ' does not check social.current_member()');
    end if;
  end loop;
  -- The aggregate helper is server use only.
  if to_regprocedure('social.audience_figures(uuid, uuid[])') is null
     or has_function_privilege('authenticated', 'social.audience_figures(uuid, uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'social.audience_figures(uuid, uuid[])', 'EXECUTE') then
    bad := bad || 'social.audience_figures is missing or callable by members'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-UX-001 baseline: %', bad;
  end if;
  raise notice 'PASS: SP-UX-001 baseline: the milestones are private and removed with the account; the eight new member functions run as their owner, for signed-in members only, through the membership and document acceptance checks';
end $$;

do $$
declare
  bad text[] := '{}';
  src text;
begin
  -- The Shared list is the member's own only (until the privacy notice names it).
  src := (select prosrc from pg_proc where oid = 'public.app_member_shares_page(uuid, timestamp with time zone, integer)'::regprocedure);
  if position('p_member <> v_uid' in src) = 0 or position('social.visible_members' in src) = 0 or position('s.deleted_at is null' in src) = 0 then
    bad := bad || 'app_member_shares_page: not own-only, or without visibility and deletion'::text;
  end if;
  -- Resurfacing: the first followed share only, the 7-day windows, the engagement, mute, visibility and own-post exclusions.
  src := (select prosrc from pg_proc where oid = 'public.app_feed_resurfaced(integer)'::regprocedure);
  if position('distinct on (fs.post_id)' in src) = 0 or position('order by fs.post_id, fs.created_at, fs.reposter_id' in src) = 0
     or position('fs.created_at <= s.created_at + interval ''7 days''' in src) = 0 or position('fs.created_at > pg_catalog.now() - interval ''7 days''' in src) = 0
     or position('social.saves' in src) = 0 or position('social.comments c where c.author_id = v_uid' in src) = 0 or position('social.shares' in src) = 0
     or position('mu.creator_id in (s.author_id, fs.reposter_id)' in src) = 0 or position('join social.visible_members sp' in src) = 0
     or position('s.author_id <> v_uid' in src) = 0 or position('s.deleted_at is null' in src) = 0 then
    bad := bad || 'app_feed_resurfaced: a resurfacing rule is missing'::text;
  end if;
  -- Discovery: the exclusions of app_discover_content and an order without engagement or score.
  src := (select prosrc from pg_proc where oid = 'public.app_discover_feed(text, integer)'::regprocedure);
  if position('social.visible_members' in src) = 0 or position('social.mutes' in src) = 0 or position('social.follows' in src) = 0
     -- Uncategorized posts were left out until D7 (20270118100000), which admits them through discover.post_subjects.
     or position('s.deleted_at is null' in src) = 0
     or (position('s.topic is not null' in src) = 0 and position('discover.post_subjects(' in src) = 0)
     or position('interval ''30 days''' in src) = 0
     -- The final order is the tier, the round and the daily rotation, then recency: nothing else. Where M2
     -- (20261231500000) is applied, the same order inside each band, less a bounded repost lift (052 checks it).
     or (src !~ 'order by e\.t, e\.nth, pg_catalog\.md5\(s\.author_id::text \|\| v_day\), s\.created_at desc, s\.id\s+limit '
         and (to_regprocedure('social.discover_repost_lift(uuid[])') is null
              or src !~ 'order by pg_catalog\.md5\(s\.author_id::text \|\| v_day\), s\.created_at desc, s\.id\) as band_pos'
              or src !~ 'order by e\.t, e\.nth, e\.band_pos - e\.lift, e\.lift desc, e\.band_pos\s+limit ')) then
    bad := bad || 'app_discover_feed: an exclusion is missing or the order reads engagement'::text;
  end if;
  -- Insights: author only, threshold 5, no member id in the answer.
  src := (select prosrc from pg_proc where oid = 'public.app_post_insights(uuid)'::regprocedure);
  if position('s.author_id = v_uid' in src) = 0 then
    bad := bad || 'app_post_insights: not author-only'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'social.audience_figures(uuid, uuid[])'::regprocedure);
  if position('t.unique_viewers < 5' in src) = 0 or position('social.follow_events' in src) = 0 or position('m.added_at <= a.seen_at' in src) = 0
     or src ~* 'jsonb_build_object\([^)]*member_id' then
    bad := bad || 'social.audience_figures: threshold, view-time status or no member id'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-UX-001 baseline rules: %', bad;
  end if;
  raise notice 'PASS: SP-UX-001 baseline rules: the Shared list is own-only; resurfacing keeps the first-share, 7-day, engagement, mute, block and own-post rules; Discovery keeps every exclusion and never orders by engagement; insights are author-only, suppressed below 5 viewers, by status at view time, without member ids';
end $$;

\else
\echo 'Skipped 051_ux_baseline.sql: 20261231400000 is not applied here.'
\endif
