-- Staging-safe, read-only: SP-PRODUCT-007 Porcelain video thumbnails, poster backfill (20270130600000).
--   * public.app_my_videos_without_poster is owner-run, stable, with an empty search path, callable by members only,
--     writes nothing, answers for the caller only (author and upload owner), at most three, and nothing while video
--     playback is off;
--   * public.app_video_upload_paths keeps its signature, gate and grants: open uploads for 24 hours as before, and a
--     published one only for its owner, without a poster, on a live post (not deleted, not hidden);
--   * public.svc_video_poster_stored stays service only, keeps its 200 KB bound and never replaces a poster.
-- Catalog reads only. Skipped until 20270130600000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_my_videos_without_poster(integer)') is not null as vpb_applied \gset
\if :vpb_applied

do $$
declare
  bad text[] := '{}';
  r text;
  l regprocedure := 'public.app_my_videos_without_poster(integer)'::regprocedure;
  p regprocedure := 'public.app_video_upload_paths(uuid)'::regprocedure;
  s regprocedure := 'public.svc_video_poster_stored(uuid, integer)'::regprocedure;
  dl text := pg_get_functiondef('public.app_my_videos_without_poster(integer)'::regprocedure);
  dp text := pg_get_functiondef('public.app_video_upload_paths(uuid)'::regprocedure);
  ds text := pg_get_functiondef('public.svc_video_poster_stored(uuid, integer)'::regprocedure);
begin
  foreach r in array array['l', 'p'] loop
    if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc
            where oid = case r when 'l' then l else p end) then
      bad := bad || format('%s is not owner-run, stable, with an empty search path', case r when 'l' then 'app_my_videos_without_poster' else 'app_video_upload_paths' end);
    end if;
    if has_function_privilege('anon', case r when 'l' then l else p end, 'EXECUTE')
       or not has_function_privilege('authenticated', case r when 'l' then l else p end, 'EXECUTE') then
      bad := bad || format('%s is callable anonymously or not by members', case r when 'l' then 'app_my_videos_without_poster' else 'app_video_upload_paths' end);
    end if;
  end loop;
  if dl ~* '(insert\s+into|update\s|delete\s+from)' or dp ~* '(insert\s+into|update\s|delete\s+from)' then
    bad := bad || 'a read of 20270130600000 writes'::text;
  end if;
  if position('p_limit < 1 or p_limit > 3' in dl) = 0
     or position('ops.feature_on(''video_playback'')' in dl) = 0
     or position('s.author_id = v_uid' in dl) = 0
     or position('u.user_id = v_uid' in dl) = 0
     or position('s.deleted_at is null and s.hidden_at is null' in dl) = 0
     or position('u.feed_bytes is null' in dl) = 0 then
    bad := bad || 'app_my_videos_without_poster lost its limit, playback gate, owner rule, live rule or poster rule'::text;
  end if;
  if position('u.user_id = v_uid' in dp) = 0
     or position('u.status in (''pending'', ''stored'') and u.created_at > pg_catalog.now() - interval ''24 hours''' in dp) = 0
     or position('u.status = ''published'' and u.purpose = ''post'' and u.feed_bytes is null' in dp) = 0
     or position('s.author_id = v_uid' in dp) = 0
     or position('s.deleted_at is null and s.hidden_at is null' in dp) = 0 then
    bad := bad || 'app_video_upload_paths lost its owner rule, its 24 hours, or answers for a published video other than the owner''s posterless live one'::text;
  end if;
  if not (select prosecdef from pg_proc where oid = s) then
    bad := bad || 'svc_video_poster_stored is not owner-run'::text;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, s, 'EXECUTE') then
      bad := bad || format('%s can call svc_video_poster_stored', r);
    end if;
  end loop;
  if position('p_bytes not between 1 and 204800' in ds) = 0
     or position('u.status = ''published'' and u.purpose = ''post'' and u.feed_bytes is null' in ds) = 0
     or position('s.deleted_at is null and s.hidden_at is null' in ds) = 0 then
    bad := bad || 'svc_video_poster_stored lost its 200 KB bound or could replace a poster or fill a removed post'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-007 video poster backfill: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-007 video poster backfill: the owner alone lists and fills at most three posterless live videos; open uploads keep their 24 hours; a poster is never replaced; the service step stays service only; reads write nothing';
end $$;

\else
\echo 'SKIP: 140_sp007_video_poster_backfill.sql (20270130600000 not applied)'
\endif
