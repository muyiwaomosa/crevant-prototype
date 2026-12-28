-- Staging-safe, read-only: SP-PRODUCT-007 Porcelain video thumbnails, posters for existing videos (20270130700000).
--   * public.svc_videos_without_poster is owner-run, stable, with an empty search path, callable by the service role
--     only (never by members or anonymously), writes nothing, lists at most ten published post videos without a poster on
--     live posts (not deleted, not hidden), newest first;
--   * public.svc_video_poster_stored stays service only, keeps its 200 KB bound and never replaces a poster.
-- Catalog reads only. Skipped until 20270130700000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.svc_videos_without_poster(integer, uuid)') is not null as vpr_applied \gset
\if :vpr_applied

do $$
declare
  bad text[] := '{}';
  r text;
  l regprocedure := 'public.svc_videos_without_poster(integer, uuid)'::regprocedure;
  s regprocedure := 'public.svc_video_poster_stored(uuid, integer)'::regprocedure;
  dl text := pg_get_functiondef('public.svc_videos_without_poster(integer, uuid)'::regprocedure);
  ds text := pg_get_functiondef('public.svc_video_poster_stored(uuid, integer)'::regprocedure);
begin
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = l) then
    bad := bad || 'svc_videos_without_poster is not owner-run, stable, with an empty search path'::text;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, l, 'EXECUTE') then
      bad := bad || format('%s can call svc_videos_without_poster', r);
    end if;
    if has_function_privilege(r, s, 'EXECUTE') then
      bad := bad || format('%s can call svc_video_poster_stored', r);
    end if;
  end loop;
  if not has_function_privilege('service_role', l, 'EXECUTE') then
    bad := bad || 'the service role cannot call svc_videos_without_poster'::text;
  end if;
  if dl ~* '(insert\s+into|update\s|delete\s+from)' then
    bad := bad || 'svc_videos_without_poster writes'::text;
  end if;
  if position('p_limit < 1 or p_limit > 10' in dl) = 0
     or position('u.kind = ''video'' and u.status = ''published'' and u.purpose = ''post'' and u.feed_bytes is null' in dl) = 0
     or position('s.author_id = u.user_id' in dl) = 0
     or position('s.deleted_at is null and s.hidden_at is null' in dl) = 0 then
    bad := bad || 'svc_videos_without_poster lost its limit, its published posterless rule, its author rule or its live rule'::text;
  end if;
  if position('p_bytes not between 1 and 204800' in ds) = 0
     or position('u.status = ''published'' and u.purpose = ''post'' and u.feed_bytes is null' in ds) = 0 then
    bad := bad || 'svc_video_poster_stored lost its 200 KB bound or could replace a poster'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-007 video poster runner: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-007 video poster runner: the service role alone lists at most ten posterless live videos; reads write nothing; a poster is never replaced';
end $$;

\else
\echo 'SKIP: 141_sp007_video_poster_runner.sql (20270130700000 not applied)'
\endif
