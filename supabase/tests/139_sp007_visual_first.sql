-- Staging-safe, read-only: SP-PRODUCT-007 visual first (20270130500000).
--   * the visual_first switch exists (on or off is the founder's decision: reported, not required, and only ever turned
--     on by a recorded founder change) and app_features names it;
--   * social.post_listable runs as the caller, stable, with an empty search path, reads the switch, never writes, and is
--     closed to members;
--   * public.app_create_post(text) and (text, uuid) refuse media_required while the switch is on, except a take marked by
--     public.app_create_reaction, which clears its mark straight after; a repeat of a stored request is decided first;
--   * every listing the migration replaced reads social.post_listable behind a once-per-query switch read, keeps its owner-run, stable, empty-search-path
--     form and its member-only grant; the profile reads keep the member's own posts;
--   * none of them writes: no insert, update or delete in any listing, and no points, rewards or ledger reads added.
-- Catalog reads only. Skipped until 20270130500000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('social.post_listable(uuid)') is not null as vf_applied \gset
\if :vf_applied

do $$
declare
  bad text[] := '{}';
  h regprocedure := 'social.post_listable(uuid)'::regprocedure;
  dh text := (select prosrc from pg_proc where oid = 'social.post_listable(uuid)'::regprocedure);
  f regprocedure;
  src text;
  w text;
begin
  if not exists (select 1 from ops.feature_switches where feature = 'visual_first') then
    bad := bad || 'the visual_first switch is missing'::text;
  elsif (select enabled from ops.feature_switches where feature = 'visual_first')
        and not exists (select 1 from ops.feature_switch_events e where e.feature = 'visual_first' and e.enabled and e.changed_by like 'founder:%') then
    bad := bad || 'the visual_first switch is on with no recorded founder change'::text;
  end if;
  if position('''visual_first'', ops.feature_on(''visual_first'')' in pg_get_functiondef('public.app_features()'::regprocedure)) = 0 then
    bad := bad || 'app_features does not name visual_first'::text;
  end if;

  -- The helper.
  if not (select not prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = h) then
    bad := bad || 'social.post_listable is not caller-run, stable, with an empty search path'::text;
  end if;
  if has_function_privilege('anon', h, 'EXECUTE') or has_function_privilege('authenticated', h, 'EXECUTE') then
    bad := bad || 'members can call social.post_listable'::text;
  end if;
  if position('ops.feature_on(''visual_first'')' in dh) = 0 or position('media_kind is not null' in dh) = 0
     or position('social.reactions' in dh) = 0 or position('official_account' in dh) = 0
     or dh ~* '\m(insert|update|delete)\M' then
    bad := bad || 'social.post_listable does not read the switch, media, takes and the official account only'::text;
  end if;

  -- Publishing.
  foreach w in array array['public.app_create_post(text)', 'public.app_create_post(text, uuid)'] loop
    src := (select prosrc from pg_proc where oid = w::regprocedure);
    if position('ops.feature_on(''visual_first'')' in src) = 0 or position('media_required' in src) = 0
       or position('splitpost.visual_first_take' in src) = 0 then
      bad := bad || format('%s does not refuse media_required while visual_first is on', w);
    end if;
  end loop;
  src := (select prosrc from pg_proc where oid = 'public.app_create_post(text, uuid)'::regprocedure);
  if position('request_reused' in src) = 0 or position('request_reused' in src) > position('media_required' in src) then
    bad := bad || 'app_create_post(text, uuid) does not decide a repeat of a stored request first'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure);
  if position('set_config(''splitpost.visual_first_take'', ''on'', true)' in src) = 0
     or position('set_config(''splitpost.visual_first_take'', '''', true)' in src) = 0 then
    bad := bad || 'app_create_reaction does not mark its own call and clear it'::text;
  end if;

  -- The listings.
  foreach w in array array[
      'public.app_home_feed_page(text, timestamp with time zone, uuid, integer)',
      'public.app_feed_items_page(timestamp with time zone, uuid, integer, text)',
      'public.app_feed_page(timestamp with time zone, uuid, integer, text)',
      'public.app_feed(timestamp with time zone, integer)',
      'public.app_feed_resurfaced(integer)',
      'public.app_home_priority(integer)',
      'public.app_unseen_creators()',
      'public.app_catch_up(uuid, timestamp with time zone, uuid)',
      'public.app_discover_feed(text, integer)',
      'public.app_discover_content(text, integer)',
      'public.app_discover_topic_posts(text, integer)',
      'public.app_popular_posts(text, integer)',
      'public.app_search_posts(text, integer)',
      'public.app_search_all(text)',
      'public.app_member_shares_page(uuid, timestamp with time zone, integer)',
      'public.app_member_posts_page(uuid, timestamp with time zone, uuid, integer)',
      'public.app_member_posts(uuid, timestamp with time zone, integer)',
      'public.app_member_posts_kind_page(uuid, text, timestamp with time zone, uuid, integer)',
      'public.app_member_post_counts(uuid)',
      'public.app_suggested_creators(integer)',
      'public.app_discover_people(text, text, integer)',
      'public.app_discover(text, integer)',
      'public.app_discover_people_cards(text, text, integer)'] loop
    f := w::regprocedure;
    src := (select prosrc from pg_proc where oid = f);
    if position('((select not ops.feature_on(''visual_first'')) or social.post_listable(s.id))' in src) = 0 then
      bad := bad || format('%s does not read social.post_listable behind a once-per-query switch read', w);
    end if;
    if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
      bad := bad || format('%s is not a stable owner-run function with an empty search path for members only', w);
    end if;
    if src ~* '\m(insert into|update social|delete from)\M' or src ~ '(points_ledger|loyalty_ledger)' then
      bad := bad || format('%s writes or reads a ledger', w);
    end if;
  end loop;
  -- app_topic_posts records a topic page view (volatile since 20270126300000), as before; it still reads the helper.
  if position('social.post_listable(s.id)' in (select prosrc from pg_proc where oid = 'public.app_topic_posts(text, timestamp with time zone, uuid, integer, text)'::regprocedure)) = 0 then
    bad := bad || 'app_topic_posts does not read social.post_listable'::text;
  end if;
  foreach w in array array['discover.rank(uuid, integer, jsonb)',
                           'ops.home_suggest(uuid, text, uuid[], integer, timestamp with time zone, timestamp with time zone)'] loop
    src := (select prosrc from pg_proc where oid = w::regprocedure);
    if position('social.post_listable(' in src) = 0 then
      bad := bad || format('%s does not read social.post_listable', w);
    end if;
    if has_function_privilege('anon', w::regprocedure, 'EXECUTE') or has_function_privilege('authenticated', w::regprocedure, 'EXECUTE') then
      bad := bad || format('members can call %s', w);
    end if;
  end loop;
  -- The member keeps every post of their own on their profile.
  foreach w in array array['public.app_member_posts_page(uuid, timestamp with time zone, uuid, integer)',
                           'public.app_member_posts(uuid, timestamp with time zone, integer)',
                           'public.app_member_posts_kind_page(uuid, text, timestamp with time zone, uuid, integer)'] loop
    if position('(s.author_id = v_uid or ((select not ops.feature_on(''visual_first'')) or social.post_listable(s.id)))' in (select prosrc from pg_proc where oid = w::regprocedure)) = 0 then
      bad := bad || format('%s does not keep the member''s own posts', w);
    end if;
  end loop;
  if position('(p_member = v_uid or ((select not ops.feature_on(''visual_first'')) or social.post_listable(s.id)))' in (select prosrc from pg_proc where oid = 'public.app_member_post_counts(uuid)'::regprocedure)) = 0 then
    bad := bad || 'app_member_post_counts does not count every post of the member''s own'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: visual first: %', bad;
  end if;
  raise notice 'PASS: visual first: the switch (%) and its helper are in place; new original posts need media while it is on (takes may be written); every listing reads the helper, the member keeps their own, and nothing writes',
    (select case when enabled then 'on' else 'off' end from ops.feature_switches where feature = 'visual_first');
end $$;

\else
\echo 'SKIP: 139_sp007_visual_first (20270130500000 not applied)'
\endif
