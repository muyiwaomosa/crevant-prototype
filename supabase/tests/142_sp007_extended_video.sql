-- Staging-safe, read-only: SP-PRODUCT-007 extended video (20270130800000).
--   * originals: 900 seconds and 314572800 bytes in app_video_status, app_video_upload_begin, svc_video_upload_stored, the
--     upload columns and the post-videos bucket; photos unchanged (600 KB);
--   * the member allowance comes from ops.media_settings.video_member_cap_bytes (at least 1 GiB, at most 10 GiB), and
--     uploads on their way count at 300 MiB;
--   * video reactions stay at 300 seconds: the trigger on social.reactions runs the caller's-privileges check, which no
--     member or visitor can call; sequenced clips keep 300 seconds each and in all; moments up to 900000 ms;
--   * every function keeps its owner rights, empty search path and grants.
-- Catalog reads only. Skipped until 20270130800000 is applied.

\set ON_ERROR_STOP on
select exists (select 1 from pg_attribute where attrelid = to_regclass('ops.media_settings') and attname = 'video_member_cap_bytes' and not attisdropped) as evx_applied \gset
\if :evx_applied

do $$
declare
  bad text[] := '{}';
  st text := pg_get_functiondef('public.app_video_status()'::regprocedure);
  bg text := pg_get_functiondef('public.app_video_upload_begin(integer, integer, text)'::regprocedure);
  sv text := pg_get_functiondef('public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text)'::regprocedure);
  mb text := pg_get_functiondef('ops.video_member_bytes(uuid)'::regprocedure);
  rv text := pg_get_functiondef('social.reaction_video_length()'::regprocedure);
  sq text := pg_get_functiondef('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure);
  c text;
  f text;
begin
  if position('''max_seconds'', 900' in st) = 0 or position('''max_bytes'', 314572800' in st) = 0
     or position('''reaction_max_seconds'', 300' in st) = 0 or position('video_member_cap_bytes' in st) = 0 then
    bad := bad || 'app_video_status does not answer 900 s, 300 MiB, reactions at 300 s and the member allowance'::text;
  end if;
  if position('p_bytes > 314572800' in bg) = 0 or position('p_duration_ms > 900000' in bg) = 0
     or position('> v_member_cap' in bg) = 0 or position('ops.videos_open()' in bg) = 0 or position('ops.video_tester(v_uid)' in bg) = 0
     or position('>= 15' in bg) = 0 or position('>= 5' in bg) = 0 or position('storage_full' in bg) = 0 then
    bad := bad || 'app_video_upload_begin lost a limit or a rule'::text;
  end if;
  if position('p_duration_ms > 900000' in sv) = 0 or position('p_bytes > 314572800 or p_bytes <> u.declared_bytes' in sv) = 0
     or position('''avc1'', ''avc3''' in sv) = 0 or position('> 1280' in sv) = 0 or position('> 720' in sv) = 0
     or position('ops.member_access_active' in sv) = 0 or position('interval ''2 hours''' in sv) = 0 then
    bad := bad || 'svc_video_upload_stored lost a limit or a rule'::text;
  end if;
  if position('greatest(u.declared_bytes, 314572800)' in mb) = 0 then
    bad := bad || 'uploads on their way do not count at 300 MiB'::text;
  end if;
  c := pg_get_constraintdef((select oid from pg_constraint where conname = 'media_uploads_duration_ms_check' and conrelid = 'social.media_uploads'::regclass));
  if c !~ '900000' then bad := bad || ('duration_ms: ' || coalesce(c, 'missing')); end if;
  c := pg_get_constraintdef((select oid from pg_constraint where conname = 'media_uploads_declared_bytes_check' and conrelid = 'social.media_uploads'::regclass));
  if c !~ '314572800' then bad := bad || ('declared_bytes: ' || coalesce(c, 'missing')); end if;
  c := pg_get_constraintdef((select oid from pg_constraint where conname = 'media_uploads_full_bytes_check' and conrelid = 'social.media_uploads'::regclass));
  if c !~ '314572800' or c !~ '614400' then bad := bad || ('full_bytes: ' || coalesce(c, 'missing')); end if;
  c := pg_get_constraintdef((select oid from pg_constraint where conname = 'take_segments_at_ms_check' and conrelid = 'social.take_segments'::regclass));
  if c !~ '900000' then bad := bad || ('take_segments.at_ms: ' || coalesce(c, 'missing')); end if;
  c := pg_get_constraintdef((select oid from pg_constraint where conname = 'take_segments_duration_ms_check' and conrelid = 'social.take_segments'::regclass));
  if c !~ '300000' or position('v_total > 300000' in sq) = 0 then
    bad := bad || 'sequenced clips lost their 300 second limits'::text;
  end if;
  c := pg_get_constraintdef((select oid from pg_constraint where conname = 'media_settings_video_member_cap_bytes_check' and conrelid = 'ops.media_settings'::regclass));
  if c !~ '1073741824' or c !~ '10737418240' then bad := bad || ('video_member_cap_bytes: ' || coalesce(c, 'missing')); end if;
  -- Video reactions: 300 seconds, on every new reaction.
  if not exists (select 1 from pg_trigger t where t.tgname = 'reactions_video_length' and t.tgrelid = 'social.reactions'::regclass
                 and t.tgfoid = 'social.reaction_video_length()'::regprocedure and t.tgenabled = 'O' and not t.tgisinternal)
     or position('u.duration_ms > 300000' in rv) = 0 or position('video_too_long' in rv) = 0 then
    bad := bad || 'video reactions are not held to 300 seconds'::text;
  end if;
  if (select prosecdef from pg_proc where oid = 'social.reaction_video_length()'::regprocedure)
     or not (select coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = 'social.reaction_video_length()'::regprocedure) then
    bad := bad || 'the reaction check is not caller-run with an empty search path'::text;
  end if;
  -- Grants unchanged.
  foreach f in array array['public.app_video_status()', 'public.app_video_upload_begin(integer, integer, text)'] loop
    if has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f::regprocedure) then
      bad := bad || (f || ' is not a members-only, owner-run function with an empty search path');
    end if;
  end loop;
  foreach f in array array['public.svc_video_upload_stored(uuid, integer, integer, integer, integer, text)', 'ops.video_member_bytes(uuid)', 'social.reaction_video_length()'] loop
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      bad := bad || (f || ' is callable by members or visitors');
    end if;
  end loop;
  if to_regclass('storage.buckets') is not null
     and (select count(*) from storage.buckets b where b.id = 'post-videos' and b.public is false and b.file_size_limit = 314572800) <> 1 then
    bad := bad || 'the private post-videos bucket does not take 314572800 bytes'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-007 extended video: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-007 extended video: originals 900 s and 314572800 bytes at every server step and in the bucket; the member allowance from settings (1 to 10 GiB, now % bytes); video reactions 300 s on every new reaction; sequenced clips 300 s; moments to 900000 ms; grants unchanged',
    (select s.video_member_cap_bytes from ops.media_settings s where s.id);
end $$;

\else
\echo 'SKIP: 142_sp007_extended_video.sql (20270130800000 not applied)'
\endif
