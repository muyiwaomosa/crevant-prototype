-- Staging-safe, read-only: SP-PRODUCT-007H Porcelain Activity, Conversations view (20270130400000).
--   * social.conversation_unread_comments exists, runs as the caller with an empty search path, is stable, writes
--     nothing and is closed to members (anon and authenticated);
--   * public.app_my_conversations keeps its signature, stays owner-run, stable, with an empty search path, callable by
--     members only, writes nothing, keeps its five fields and adds reply_count, media, latest_replies and
--     newest_unread_id;
--   * public.app_activity_summary keeps new, unread_replies (through social.bell_unread_after since Notifications was
--     last opened) and conversations_unread, gated as before, and adds conversations_beyond only while conversations is
--     on, read from the very items new counts.
-- Catalog reads only. Skipped until 20270130400000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('social.conversation_unread_comments(uuid, uuid)') is not null as cv2_applied \gset
\if :cv2_applied

do $$
declare
  bad text[] := '{}';
  r text;
  h regprocedure := 'social.conversation_unread_comments(uuid, uuid)'::regprocedure;
  c regprocedure := 'public.app_my_conversations(integer)'::regprocedure;
  f regprocedure := 'public.app_activity_summary()'::regprocedure;
  dh text := pg_get_functiondef('social.conversation_unread_comments(uuid, uuid)'::regprocedure);
  dc text := pg_get_functiondef('public.app_my_conversations(integer)'::regprocedure);
  d text := pg_get_functiondef('public.app_activity_summary()'::regprocedure);
  k text;
begin
  if not (select not prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = h) then
    bad := bad || 'social.conversation_unread_comments is not caller-run, stable, with an empty search path'::text;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, h, 'EXECUTE') then
      bad := bad || format('%s can call social.conversation_unread_comments', r);
    end if;
  end loop;
  if dh ~* '(insert\s+into|update\s|delete\s+from)' or dc ~* '(insert\s+into|update\s|delete\s+from)' or d ~* '(insert\s+into|update\s|delete\s+from)' then
    bad := bad || 'a function of 20270130400000 writes'::text;
  end if;
  foreach r in array array['c', 'f'] loop
    if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc
            where oid = case r when 'c' then c else f end) then
      bad := bad || format('%s is not owner-run, stable, with an empty search path', case r when 'c' then 'app_my_conversations' else 'app_activity_summary' end);
    end if;
    if has_function_privilege('anon', case r when 'c' then c else f end, 'EXECUTE')
       or not has_function_privilege('authenticated', case r when 'c' then c else f end, 'EXECUTE') then
      bad := bad || format('%s is callable anonymously or not by members', case r when 'c' then 'app_my_conversations' else 'app_activity_summary' end);
    end if;
  end loop;
  foreach k in array array['post_id', 'author', 'excerpt', 'last_activity', 'unread', 'reply_count', 'media', 'latest_replies', 'newest_unread_id'] loop
    if position('''' || k || '''' in dc) = 0 then
      bad := bad || format('app_my_conversations does not return %s', k);
    end if;
  end loop;
  if position('p_limit < 1 or p_limit > 50' in dc) = 0 or position('social.conversation_state(v_uid, s.id) = ''following''' in dc) = 0 then
    bad := bad || 'app_my_conversations lost its limit or its following rule'::text;
  end if;
  if position('ops.feature_on(''activity_centre'')' in d) = 0
     or position('social.bell_unread_after(v_uid, s.id, v_seen)' in d) = 0
     or position('''conversations_unread''' in d) = 0
     or position('''conversations_beyond''' in d) = 0
     or position('if ops.feature_on(''conversations'') then' in d) = 0
     or position('social.conversation_unread_comments(v_uid' in d) = 0
     or position('social.activity_items(v_uid, null, 100)' in d) = 0 then
    bad := bad || 'app_activity_summary lost a count, its gates, or does not read conversations_beyond from the items new counts'::text;
  end if;
  if to_regprocedure('social.conversation_unread(uuid, uuid)') is null then
    bad := bad || 'social.conversation_unread is missing'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-007H conversations v2: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-007H conversations v2: the conversations add reply count, media, latest replies and the newest unread comment; the bell adds conversations_beyond while conversations is on; the helper is closed to members; nothing written';
end $$;

\else
\echo 'SKIP: 138_sp007_conversations_v2.sql (20270130400000 not applied)'
\endif
