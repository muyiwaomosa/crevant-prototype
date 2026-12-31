-- Staging-safe, read-only: the pilot of longer videos (20270203000000).
--   * the list of members is closed, and only the founder's functions read or change it;
--   * every place that lets a video through asks ops.long_videos_for, and the smaller limits are still there;
--   * a single video reaction stays within 5 minutes;
--   * no published video runs past 5 minutes unless it is within the pilot's limits.
-- Reads only. Skipped until 20270203000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('ops.long_video_members') is not null as long_video_pilot_applied \gset
\if :long_video_pilot_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  r text;
begin
  if not (select relrowsecurity from pg_class where oid = 'ops.long_video_members'::regclass) then
    bad := bad || 'ops.long_video_members has no row security'::text;
  end if;
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if has_table_privilege(r, 'ops.long_video_members', 'SELECT, INSERT, UPDATE, DELETE') then
      bad := bad || format('%s can use ops.long_video_members', r);
    end if;
    if has_function_privilege(r, 'ops.long_videos_for(uuid)', 'EXECUTE') then
      bad := bad || format('%s can call ops.long_videos_for', r);
    end if;
  end loop;
  foreach f in array array['public.app_founder_long_videos()'::regprocedure, 'public.app_founder_long_video_member(text, boolean)'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] and position('social.current_founder()' in prosrc) > 0 from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not the founder''s alone', f);
    end if;
  end loop;
  foreach f in array array['public.app_video_status()'::regprocedure, 'public.app_video_upload_begin(integer, integer, text)'::regprocedure,
                           'public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text)'::regprocedure] loop
    if (select position('ops.long_videos_for(' in prosrc) = 0 or position('115343360' in prosrc) = 0 or prosrc !~ 'else 300(000)? end' from pg_proc where oid = f) then
      bad := bad || format('%s doesn''t keep the longer limit to the pilot', f);
    end if;
  end loop;
  if (select prosrc !~ 'duration_ms > 300000' from pg_proc where oid = 'public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure)
     or (select prosrc !~ 'v_total > 300000' from pg_proc where oid = 'public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure) then
    bad := bad || 'a reaction can run past 5 minutes'::text;
  end if;
  if exists (select 1 from social.reactions x join social.post_media m on m.post_id = x.post_id join social.media_uploads u on u.id = m.upload_id where u.duration_ms > 300000) then
    bad := bad || 'a published reaction runs past 5 minutes'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: longer videos pilot: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: longer videos pilot: a closed list only the founder changes, the longer limit for the pilot alone, reactions within 5 minutes (now %)',
    case when ops.feature_on('long_videos') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 161_long_video_pilot.sql (20270203000000 not applied)'
\endif
