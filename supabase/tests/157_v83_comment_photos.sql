-- Staging-safe, read-only: Splitpost v8.3, photos in comments (20270131980000).
--   * the comment_photos switch exists (on or off is the founder's decision: reported, not required; it was created
--     off) and app_features names it, keeping every switch it named before;
--   * social.comment_media: row level security on, nothing granted to members; one photo per comment and one comment
--     per upload; the description rule of post_media (1 to 250 characters, no control characters);
--   * comments_body_valid still refuses an empty body without a photo (and allows one only with attachment_kind);
--   * app_comment_photo_ready, app_add_comment_photo and app_comment_photos: owner-run, empty search path, members only
--     (never anon or public); the write checks both switches, the photo gate, the 20 a day limit, the caller's own
--     stored upload, the comment rate limit and the request id; the read keeps app_conversation's visibility rules;
--   * app_conversation returns each comment's media; app_report keeps a comment's photo with the post media keys
--     (so ops.snapshot_holds_path holds it as evidence);
--   * the deletion triggers and the live-photo guard on the deletion queue exist;
--   * no points, award, ledger, balance, shadow or view table is named by any new function (a photo never earns).
-- Catalog reads only. Skipped until 20270131980000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_comment_photos(uuid[])') is not null as v83cp_applied \gset
\if :v83cp_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  d text;
  w text;
  t regclass := 'social.comment_media'::regclass;
begin
  -- The switch.
  if not exists (select 1 from ops.feature_switches where feature = 'comment_photos') then
    bad := bad || 'the comment_photos switch is missing'::text;
  end if;
  d := pg_get_functiondef('public.app_features()'::regprocedure);
  foreach w in array array['comment_photos', 'design_v3', 'visual_first', 'conversations', 'reactions', 'ads'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  -- The table.
  if not (select relrowsecurity from pg_class where oid = t)
     or has_table_privilege('authenticated', t, 'SELECT') or has_table_privilege('anon', t, 'SELECT')
     or has_table_privilege('authenticated', t, 'INSERT') or has_table_privilege('authenticated', t, 'UPDATE')
     or has_table_privilege('authenticated', t, 'DELETE') then
    bad := bad || 'social.comment_media is open to members'::text;
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = t and c.contype = 'p' and pg_get_constraintdef(c.oid) = 'PRIMARY KEY (comment_id)')
     or not exists (select 1 from pg_constraint c where c.conrelid = t and c.contype = 'u' and pg_get_constraintdef(c.oid) = 'UNIQUE (upload_id)') then
    bad := bad || 'social.comment_media is not one photo per comment and one comment per upload'::text;
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = t and pg_get_constraintdef(c.oid) like '%char_length(description)%250%') then
    bad := bad || 'the description is not limited to 250 characters'::text;
  end if;
  -- An empty comment needs a photo.
  d := (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = 'social.comments'::regclass and c.conname = 'comments_body_valid');
  if d is null or position('char_length(body) >= 1' in d) = 0 or position('<= 1000' in d) = 0
     or position('attachment_kind IS NOT NULL' in d) = 0 or position('body = ''''::text' in d) = 0 then
    bad := bad || format('comments_body_valid does not keep the text rule with an empty body only for a photo: %s', d);
  end if;
  -- The functions.
  foreach f in array array['public.app_comment_photo_ready()'::regprocedure,
                           'public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text)'::regprocedure,
                           'public.app_comment_photos(uuid[])'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE')
       or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not an owner-run function with an empty search path for members only', f);
    end if;
    if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.oid = f and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
      bad := bad || format('%s is executable by public', f);
    end if;
    d := (select prosrc from pg_proc where oid = f);
    if position('social.current_member()' in d) = 0 then
      bad := bad || format('%s does not check the signed-in member', f);
    end if;
  end loop;
  foreach f in array array['public.app_comment_photo_ready()'::regprocedure,
                           'public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text)'::regprocedure,
                           'public.app_comment_photos(uuid[])'::regprocedure,
                           'social.comment_photo_gate(uuid)'::regprocedure, 'social.comment_photos_today(uuid)'::regprocedure,
                           'social.comment_media_json(uuid)'::regprocedure, 'ops.comment_media_on_delete()'::regprocedure,
                           'ops.post_comment_media_on_delete()'::regprocedure, 'ops.comment_media_removed()'::regprocedure,
                           'ops.keep_live_comment_media()'::regprocedure, 'ops.queue_hidden_comment_media(text, text)'::regprocedure] loop
    d := (select prosrc from pg_proc where oid = f);
    foreach w in array array['points_ledger', 'loyalty_', 'recognition_awards', 'shadow_', 'award_holds', 'post_views', 'balances', 'sim.award', 'meaningful_comment'] loop
      if position(w in d) > 0 then
        bad := bad || format('%s mentions %s (a photo never earns)', f, w);
      end if;
    end loop;
    if (select n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.oid = f) <> 'public' and (has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')) then
      bad := bad || format('%s is callable by members', f);
    end if;
  end loop;
  d := (select prosrc from pg_proc where oid = 'social.comment_photo_gate(uuid)'::regprocedure);
  if position('ops.feature_on(''conversations'')' in d) = 0 or position('ops.feature_on(''comment_photos'')' in d) = 0
     or position('ops.photos_open()' in d) = 0 or position('>= 20' in d) = 0 or position('comment_photo_limit' in d) = 0 then
    bad := bad || 'the comment photo gate does not check both switches, the photo gate and the 20 a day limit'::text;
  end if;
  d := (select prosrc from pg_proc where oid = 'public.app_add_comment_photo(uuid, text, uuid, uuid, uuid, text)'::regprocedure);
  if position('social.comment_photo_gate(v_uid)' in d) = 0 or position('x.user_id = v_uid' in d) = 0
     or position('u.status <> ''stored''' in d) = 0 or position('interval ''30 minutes''' in d) = 0
     or position('social.rate_check(''comment'', v_uid)' in d) = 0 or position('request_reused' in d) = 0
     or position('social.comment_hidden(p_parent)' in d) = 0 then
    bad := bad || 'app_add_comment_photo does not keep the gate, the caller''s own fresh upload, the rate limit, the request id and the reply rules'::text;
  end if;
  if (select provolatile from pg_proc where oid = 'public.app_comment_photos(uuid[])'::regprocedure) <> 's' then
    bad := bad || 'app_comment_photos is not stable'::text;
  end if;
  d := (select prosrc from pg_proc where oid = 'public.app_comment_photos(uuid[])'::regprocedure);
  if position('social.visible_members' in d) = 0 or position('c.deleted_at is null' in d) = 0 or position('s.deleted_at is null' in d) = 0
     or position('social.comment_hidden' in d) = 0 or position('> 100' in d) = 0 then
    bad := bad || 'app_comment_photos does not keep app_conversation''s visibility (or reads more than 100)'::text;
  end if;
  if position('social.comment_media_json(x.id)' in (select prosrc from pg_proc where oid = 'public.app_conversation(uuid)'::regprocedure)) = 0 then
    bad := bad || 'app_conversation does not return each comment''s media'::text;
  end if;
  d := (select prosrc from pg_proc where oid = 'public.app_report(text, uuid, text, text)'::regprocedure);
  if position('social.comment_media' in d) = 0 or position('m.comment_id = c.id' in d) = 0 or position('social.post_extras' in d) = 0 then
    bad := bad || 'app_report does not keep a comment''s photo (or lost the post story)'::text;
  end if;
  -- Deletion and evidence.
  foreach w in array array['social.comments:comment_media_on_delete', 'social.posts:post_comment_media_on_delete',
                           'social.comment_media:comment_media_removed', 'ops.media_deletions:keep_live_comment_media'] loop
    if not exists (select 1 from pg_trigger where tgrelid = split_part(w, ':', 1)::regclass and tgname = split_part(w, ':', 2) and not tgisinternal) then
      bad := bad || format('trigger %s is missing', w);
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: v8.3 comment photos: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: v8.3 comment photos: switch % and named, closed table, empty comments only with a photo, owner-run members-only write, gate and read, conversations and reports carry the photo, deletion triggers and live-photo guard, nothing economic',
    case when ops.feature_on('comment_photos') then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: v8.3 comment photos (20270131980000 not applied)'
\endif
