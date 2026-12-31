-- Staging-safe, read-only: test ads in videos (20270205000000).
--   * the tables are closed to everyone but their owner's functions, and never say which video;
--   * the member functions are owner-run, empty search path, members only, behind the switch, the caller's own rows only;
--   * the totals and settings answer the founder only; nobody can call the inner functions;
--   * the rules: none under 3 minutes, one before from 3, one more from 8, two more from 15;
--   * nothing reads or writes real ads or anything economic.
-- Reads only. Skipped until 20270205000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('ops.ad_video_views') is not null as video_ads_applied \gset
\if :video_ads_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  r text;
  t text;
  d text;
begin
  foreach t in array array['ops.ad_video_views', 'ops.ad_video_settings'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      bad := bad || format('%s has no row security', t);
    end if;
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(r, t, 'SELECT, INSERT, UPDATE, DELETE') then
        bad := bad || format('%s can use %s', r, t);
      end if;
    end loop;
  end loop;
  if (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'ops.ad_video_views'::regclass and attnum > 0 and not attisdropped)
     <> array['id', 'member_id', 'ad', 'spot', 'minutes', 'shown_at', 'started_at', 'viewed_at', 'finished_at', 'skipped_at', 'skipped_s', 'clicked_at', 'hidden_at', 'went_on_at', 'failed_at'] then
    bad := bad || 'ops.ad_video_views keeps something else than the reviewed columns (never which video)'::text;
  end if;
  foreach f in array array['public.app_ad_video(uuid, boolean)'::regprocedure,
                           'public.app_ad_video_shown(uuid, uuid, text, integer)'::regprocedure,
                           'public.app_ad_video_mark(uuid, text, integer)'::regprocedure,
                           'public.app_founder_ad_video(integer)'::regprocedure,
                           'public.app_founder_ad_video_save(integer, integer)'::regprocedure] loop
    d := (select prosrc from pg_proc where oid = f);
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not an owner-run function with an empty search path for members only', f);
    end if;
    if (select proname from pg_proc where oid = f) like 'app\_founder\_%' then
      if position('social.current_founder()' in d) = 0 then bad := bad || format('%s is not the founder''s alone', f); end if;
    elsif position('social.current_member()' in d) = 0 or position('ops.feature_on(''ad_test_video'')' in d) = 0 then
      bad := bad || format('%s does not check the signed-in member and the switch', f);
    end if;
    if d ~* '(\mads\.|\msim\.|points|ledger|loyalty|award|balance|clique)' then
      bad := bad || format('%s reads real advertising, something economic or the Clique', f);
    end if;
  end loop;
  foreach f in array array['public.app_ad_video(uuid, boolean)'::regprocedure, 'public.app_ad_video_shown(uuid, uuid, text, integer)'::regprocedure] loop
    if position('ops.ad_test_real_notice_accepted' in (select prosrc from pg_proc where oid = f)) = 0 then
      bad := bad || format('%s does not ask for Privacy Notice 1.9', f);
    end if;
  end loop;
  if position('v.member_id = v_uid' in (select prosrc from pg_proc where oid = 'public.app_ad_video_mark(uuid, text, integer)'::regprocedure)) = 0 then
    bad := bad || 'app_ad_video_mark is not the caller''s own rows only'::text;
  end if;
  foreach f in array array['ops.ad_video_minutes(uuid, uuid, boolean)'::regprocedure, 'ops.ad_hidden(uuid)'::regprocedure, 'ops.ad_file_bytes(text)'::regprocedure, 'ops.ad_video_setting()'::regprocedure, 'ops.ad_video_spots(integer, integer)'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || format('%s can be called from outside', f);
    end if;
  end loop;
  if (select array_agg(ops.ad_video_spots(m)::text order by m) from unnest(array[2, 3, 7, 8, 14, 15, 20]) m) <> array['{}', '{0}', '{0}', '{0,4}', '{0,7}', '{0,5,10}', '{0,6,13}'] then
    bad := bad || 'the ads don''t go where the rules say'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: video ads: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: video ads: closed tables that name no video, the caller''s own rows only, behind the switch and Privacy Notice 1.9, founder-only totals, the placement rules, nothing economic (now %)',
    case when ops.feature_on('ad_test_video') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: video ads (20270205000000 is not applied)'
\endif
