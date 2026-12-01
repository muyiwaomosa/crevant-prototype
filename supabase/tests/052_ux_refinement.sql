-- Staging-safe, read-only: the SP-UX-001 refinement (20261231500000): profile
-- covers, Boost your score, Post Insights detail and top posts, repost
-- resurfacing once, tour progress, viewer counts on posts (F3) and the
-- bounded Discovery repost lift (F4). Catalog reads only. Skipped until applied.

\set ON_ERROR_STOP on
select to_regclass('social.profile_covers') is not null as ux_refinement_applied \gset
\if :ux_refinement_applied

do $$
declare
  bad text[] := '{}';
  t text;
  f text;
  r text;
  src text;
begin
  -- The new tables: private, row level security on, no policies, no member or visitor privileges.
  foreach t in array array['social.profile_covers', 'social.cover_uploads', 'social.cover_events', 'social.repost_firsts', 'ops.cover_report_holds'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or exists (select 1 from pg_policies where schemaname || '.' || tablename = t) then
      bad := bad || (t || ': row level security off or a policy exists');
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
        bad := bad || (r || ' has privileges on ' || t);
      end if;
    end loop;
  end loop;
  -- Covers go with the profile; uploads with the account; the focal point is 0 to 1; paths stay in the member's folder.
  if not exists (select 1 from pg_constraint where conrelid = 'social.profile_covers'::regclass and contype = 'f'
                 and confrelid = 'public.profiles'::regclass and confdeltype = 'c')
     or not exists (select 1 from pg_constraint where conrelid = 'social.cover_uploads'::regclass and contype = 'f'
                    and confrelid = 'auth.users'::regclass and confdeltype = 'c')
     or not exists (select 1 from pg_constraint where conrelid = 'social.profile_covers'::regclass and conname = 'profile_covers_path_format')
     or not exists (select 1 from pg_constraint where conrelid = 'social.cover_uploads'::regclass and conname = 'cover_uploads_path_owner')
     or (select count(*) from pg_constraint where conrelid = 'social.profile_covers'::regclass and contype = 'c'
         and pg_get_constraintdef(oid) ~ 'focal_[xy] >= \(?0\)?.* AND .*focal_[xy] <= \(?1\)?') <> 2 then
    bad := bad || 'cover tables: ownership, deletion with the account, focal bounds or path rules missing'::text;
  end if;
  -- The bucket (where Storage is installed): private, JPEG only, at most 300 KB; no storage policy names it.
  if to_regclass('storage.buckets') is not null then
    if not exists (select 1 from storage.buckets b where b.id = 'profile-covers' and not b.public and b.file_size_limit = 307200
                   and b.allowed_mime_types = array['image/jpeg']) then
      bad := bad || 'the profile-covers bucket is missing, public or not limited to 300 KB JPEG'::text;
    end if;
    if exists (select 1 from pg_policies where schemaname = 'storage' and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'profile-covers') then
      bad := bad || 'a storage policy opens the profile-covers bucket'::text;
    end if;
  end if;
  if not exists (select 1 from ops.feature_switches where feature = 'profile_covers') then
    bad := bad || 'the profile_covers switch is missing'::text;
  end if;
  -- Every new member function: owner-run, empty search path, signed-in members only, through the membership check.
  foreach f in array array['public.app_cover_status()', 'public.app_cover_begin()', 'public.app_cover_set_focus(numeric, numeric)',
                           'public.app_cover_remove()', 'public.app_covers(uuid[])', 'public.app_mod_cover_remove(uuid, text)',
                           'public.app_boost_overview()', 'public.app_post_insights_detail(uuid)', 'public.app_my_top_posts(integer)',
                           'public.app_my_tour_progress()', 'public.app_mark_tour_step(text, text)', 'public.app_post_viewer_counts(uuid[])'] loop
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
    if f = 'public.app_mod_cover_remove(uuid, text)' then
      if position('social.current_moderator()' in src) = 0 then
        bad := bad || (f || ' does not check social.current_moderator()');
      end if;
    elsif position('social.current_member()' in src) = 0 then
      bad := bad || (f || ' does not check social.current_member()');
    end if;
  end loop;
  -- The service steps: the Edge Function's service role only.
  foreach f in array array['public.svc_cover_commit(text)', 'public.svc_cover_orphan(text, text)'] loop
    if to_regprocedure(f) is null
       or has_function_privilege('anon', to_regprocedure(f), 'EXECUTE') or has_function_privilege('authenticated', to_regprocedure(f), 'EXECUTE')
       or not has_function_privilege('service_role', to_regprocedure(f), 'EXECUTE') then
      bad := bad || (f || ' is missing, callable by members or visitors, or not by the service role');
    end if;
  end loop;
  -- Helpers are server use only.
  foreach f in array array['social.cover_lock(uuid)', 'social.cover_rate_check(uuid, text)', 'social.post_insights_detail(uuid, uuid)',
                           'social.record_repost_first()', 'ops.profile_cover_retired()', 'ops.cover_report_hold()',
                           'social.post_viewer_counts(uuid[])', 'social.discover_repost_lift(uuid[])',
                           'ops.cover_events_held(uuid)', 'ops.cover_event_expired(uuid, timestamp with time zone)', 'ops.cover_events_account_deleted()'] loop
    if to_regprocedure(f) is null or has_function_privilege('anon', to_regprocedure(f), 'EXECUTE') or has_function_privilege('authenticated', to_regprocedure(f), 'EXECUTE') then
      bad := bad || (f || ' is missing or callable by members or visitors');
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-UX-001 refinement: %', bad;
  end if;
  raise notice 'PASS: SP-UX-001 refinement: the cover, repost and hold tables are private; the profile-covers bucket is private JPEG at most 300 KB with no storage policy; the switch exists; the twelve new member functions run as their owner for signed-in members only through the membership (or moderator) check; the two service steps are the service role''s only';
end $$;

do $$
declare
  bad text[] := '{}';
  src text;
begin
  -- Cleanup: a retired cover is queued; account deletion cascades to the cover record; the queue knows the bucket.
  if not exists (select 1 from pg_trigger where tgname = 'profile_cover_retired' and tgrelid = 'social.profile_covers'::regclass and tgenabled <> 'D')
     or position('ops.queue_media_deletion(''profile-covers''' in (select prosrc from pg_proc where oid = 'ops.profile_cover_retired()'::regprocedure)) = 0
     or not exists (select 1 from pg_constraint where conrelid = 'ops.media_deletions'::regclass and conname = 'media_deletions_bucket_path'
                    and pg_get_constraintdef(oid) ~ 'profile-covers') then
    bad := bad || 'covers: retired files are not queued, or the queue does not know the bucket'::text;
  end if;
  -- Cover events: never changed; removed with the account (unless a kept report holds the cover); purged after 30 days by the drain claim.
  if not exists (select 1 from pg_trigger where tgname = 'cover_events_account_deleted' and tgrelid = 'auth.users'::regclass and tgenabled <> 'D')
     or not exists (select 1 from pg_trigger where tgname = 'cover_events_no_update' and tgrelid = 'social.cover_events'::regclass and tgenabled <> 'D')
     or not exists (select 1 from pg_trigger where tgname = 'cover_events_no_delete' and tgrelid = 'social.cover_events'::regclass and tgenabled <> 'D')
     or not exists (select 1 from pg_trigger where tgname = 'cover_events_no_truncate' and tgrelid = 'social.cover_events'::regclass and tgenabled <> 'D')
     or position('ops.cover_event_expired(e.user_id, e.occurred_at) and not ops.cover_events_held(e.user_id)'
                 in (select prosrc from pg_proc where oid = 'public.svc_media_drain_claim(integer)'::regprocedure)) = 0
     or position('interval ''30 days''' in (select prosrc from pg_proc where oid = 'ops.cover_event_expired(uuid, timestamp with time zone)'::regprocedure)) = 0 then
    bad := bad || 'cover events: not removed with the account, not purged after 30 days, or changeable'::text;
  end if;
  -- Report holds: the one trigger on reports writes only the hold.
  if not exists (select 1 from pg_trigger where tgname = 'cover_report_hold' and tgrelid = 'ops.content_reports'::regclass and tgenabled <> 'D')
     or (select prosrc from pg_proc where oid = 'ops.cover_report_hold()'::regprocedure) ~* '(update|delete)\s' then
    bad := bad || 'covers: the report hold trigger is missing or changes something'::text;
  end if;
  -- The drain claim keeps its evidence, live-post and retry rules, and holds and protects covers.
  src := (select prosrc from pg_proc where oid = 'public.svc_media_drain_claim(integer)'::regprocedure);
  if position('r.snapshot is not null' in src) = 0 or position('s.deleted_at is null' in src) = 0 or position('q.attempts < 8' in src) = 0
     or position('post-videos' in src) = 0 or position('ops.cover_report_holds' in src) = 0
     or position('social.profile_covers c where c.path = q.path' in src) = 0 or position('r.data_purged_at is null or r.legal_hold' in src) = 0 then
    bad := bad || 'the drain claim lost a hold or protection'::text;
  end if;
  -- Switch: uploads, commits and repositioning need it on; links are empty while off.
  if position('ops.feature_on(''profile_covers'')' in (select prosrc from pg_proc where oid = 'public.app_cover_begin()'::regprocedure)) = 0
     or position('ops.feature_on(''profile_covers'')' in (select prosrc from pg_proc where oid = 'public.svc_cover_commit(text)'::regprocedure)) = 0
     or position('ops.feature_on(''profile_covers'')' in (select prosrc from pg_proc where oid = 'public.app_cover_set_focus(numeric, numeric)'::regprocedure)) = 0
     or position('ops.feature_on(''profile_covers'')' in (select prosrc from pg_proc where oid = 'public.app_covers(uuid[])'::regprocedure)) = 0
     or position('social.visible_members' in (select prosrc from pg_proc where oid = 'public.app_covers(uuid[])'::regprocedure)) = 0
     or position('d.hidden_at is null' in (select prosrc from pg_proc where oid = 'public.app_covers(uuid[])'::regprocedure)) = 0 then
    bad := bad || 'covers: the switch or the visibility rules are not enforced'::text;
  end if;
  -- Boost: read only, the rules in force, nothing written.
  src := (select prosrc from pg_proc where oid = 'public.app_boost_overview()'::regprocedure);
  if (select provolatile from pg_proc where oid = 'public.app_boost_overview()'::regprocedure) <> 's'
     or src ~* '(insert into|update\s+[a-z_]+\.|delete from)' or position('sim.point_rules' in src) = 0 or position('sim.connection_settings()' in src) = 0
     or position('social.meaningful_comment' in src) = 0 then
    bad := bad || 'app_boost_overview: not read-only, or not reading the rules in force'::text;
  end if;
  -- Insights: author only, threshold 5, never a member id.
  if position('s.author_id = v_uid' in (select prosrc from pg_proc where oid = 'public.app_post_insights_detail(uuid)'::regprocedure)) = 0 then
    bad := bad || 'app_post_insights_detail: not author-only'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'social.post_insights_detail(uuid, uuid)'::regprocedure);
  if position('v_t.unique_viewers < 5' in src) = 0 or position('a.n < 5' in src) = 0 or src ~* 'jsonb_build_object\([^)]*member_id' then
    bad := bad || 'social.post_insights_detail: threshold or no member id'::text;
  end if;
  if position('suppressed'' = ''false''' in (select prosrc from pg_proc where oid = 'public.app_my_top_posts(integer)'::regprocedure)) = 0 then
    bad := bad || 'app_my_top_posts: lists posts below the threshold'::text;
  end if;
  -- Reposts: the first time is kept (append-only) and resurfacing reads it.
  if not exists (select 1 from pg_trigger where tgname = 'record_repost_first' and tgrelid = 'social.reposts'::regclass and tgenabled <> 'D')
     or not exists (select 1 from pg_trigger where tgname = 'repost_firsts_append_only' and tgrelid = 'social.repost_firsts'::regclass and tgenabled <> 'D')
     or position('social.repost_firsts' in (select prosrc from pg_proc where oid = 'public.app_feed_resurfaced(integer)'::regprocedure)) = 0 then
    bad := bad || 'reposts: the first time is not kept or not used'::text;
  end if;
  -- Viewer counts (decision F3): only posts the caller may see (app_post's rules), only at 5 or more, counts only.
  src := (select prosrc from pg_proc where oid = 'public.app_post_viewer_counts(uuid[])'::regprocedure);
  if position('social.visible_members' in src) = 0 or position('s.deleted_at is null' in src) = 0 or position('c.viewers >= 5' in src) = 0
     or position('social.post_viewer_counts(v_visible)' in src) = 0
     or (select pg_get_function_result(oid) from pg_proc where oid = 'public.app_post_viewer_counts(uuid[])'::regprocedure) <> 'TABLE(post_id uuid, viewers bigint)' then
    bad := bad || 'app_post_viewer_counts: visibility, the threshold or the answer''s shape is wrong'::text;
  end if;
  -- Discovery (decision F4): M's tiers, rounds, rotation and recency, less a lift of at most 2 inside each band;
  -- the lift reads only distinct, recent, legitimate reposts, never likes, views, follows, scores or rewards.
  src := (select prosrc from pg_proc where oid = 'public.app_discover_feed(text, integer)'::regprocedure);
  if src !~ 'partition by e\.t, e\.nth\s+order by pg_catalog\.md5\(s\.author_id::text \|\| v_day\), s\.created_at desc, s\.id\) as band_pos'
     or src !~ 'order by e\.t, e\.nth, e\.band_pos - e\.lift, e\.lift desc, e\.band_pos\s+limit '
     or position('social.discover_repost_lift(' in src) = 0 or position('interval ''7 days'' as recent' in src) = 0
     or position('social.visible_members' in src) = 0 or position('social.mutes' in src) = 0 or position('social.follows' in src) = 0 then
    bad := bad || 'app_discover_feed: the order is not M''s band order with a bounded repost lift'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'social.discover_repost_lift(uuid[])'::regprocedure);
  if position('least(2::numeric' in src) = 0 or position('social.repost_firsts' in src) = 0 or position('r.reposter_id <> s.author_id' in src) = 0
     or position('e.level in (''restriction'', ''suspension'')' in src) = 0 or position('sim.integrity_flags' in src) = 0
     or position('rf.first_at > pg_catalog.now() - interval ''7 days''' in src) = 0 or position('u.created_at <= rf.first_at - interval ''7 days''' in src) = 0
     or src ~ 'social\.(likes|follows|post_views|post_opens|saves|comments)\M' or src ~* 'profile_scores|follower|connection_progress' then
    bad := bad || 'social.discover_repost_lift: a bound or exclusion is missing, or it reads popularity'::text;
  end if;
  -- Tour progress: two columns and their own-data functions.
  if (select count(*) from information_schema.columns where table_schema = 'social' and table_name = 'member_milestones'
      and column_name in ('tour_version', 'tour_step', 'tour_step_at')) <> 3 then
    bad := bad || 'tour progress columns missing'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-UX-001 refinement rules: %', bad;
  end if;
  raise notice 'PASS: SP-UX-001 refinement rules: retired covers and covers of deleted accounts are queued; cover events go with the account and after 30 days (unless a report holds the cover), held while a profile report keeps its data, never while current; the switch gates uploads; Boost is read-only from the rules in force; insights detail is author-only, thresholded at 5, without member ids; repost first times are append-only and used; tour progress is stored; viewer counts follow the post''s visibility at 5 or more; Discovery keeps M''s bands with a repost lift of at most 2 from distinct, recent, legitimate reposts';
end $$;

\else
\echo 'Skipped 052_ux_refinement.sql: 20261231500000 is not applied here.'
\endif
