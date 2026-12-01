-- Staging-safe, read-only: SP-UX-001 migration M3 (20261231600000): viewer
-- counts on other members' posts are behind the post_viewer_counts switch;
-- the author always gets their own. Catalog reads only (the switch's state is
-- reported, not required: the founder turns it on once privacy notice v1.1
-- is published and required). Skipped until applied.

\set ON_ERROR_STOP on
select coalesce((select pg_get_constraintdef(c.oid) ~ 'post_viewer_counts' from pg_constraint c
                 where c.conname = 'feature_switches_feature_check' and c.conrelid = to_regclass('ops.feature_switches')), false)
       as viewer_counts_switch_applied \gset
\if :viewer_counts_switch_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := to_regprocedure('public.app_post_viewer_counts(uuid[])');
  src text;
begin
  -- The switch exists and is changed only by the founder function (recorded, with a reason).
  if not exists (select 1 from ops.feature_switches where feature = 'post_viewer_counts') then
    bad := bad || 'the post_viewer_counts switch is missing'::text;
  end if;
  if has_table_privilege('authenticated', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('anon', 'ops.feature_switches', 'SELECT,INSERT,UPDATE,DELETE')
     or has_function_privilege('authenticated', 'ops.feature_on(text)', 'EXECUTE') then
    bad := bad || 'members or visitors can read or change switches directly'::text;
  end if;
  if position('social.current_founder()' in (select prosrc from pg_proc where oid = 'public.app_founder_set_switch(text, boolean, text)'::regprocedure)) = 0
     or position('ops.feature_switch_events' in (select prosrc from pg_proc where oid = 'public.app_founder_set_switch(text, boolean, text)'::regprocedure)) = 0 then
    bad := bad || 'app_founder_set_switch: not founder-only or not recorded'::text;
  end if;
  -- Viewer counts: M2's rules (visibility, threshold 5, counts only), plus the switch for other members' posts.
  if f is null then
    bad := bad || 'public.app_post_viewer_counts(uuid[]) is missing'::text;
  else
    src := (select prosrc from pg_proc where oid = f);
    if position('(s.author_id = v_uid or ops.feature_on(''post_viewer_counts''))' in src) = 0 then
      bad := bad || 'app_post_viewer_counts: another member''s post is counted without the post_viewer_counts switch'::text;
    end if;
    if position('social.current_member()' in src) = 0 or position('social.visible_members' in src) = 0
       or position('s.deleted_at is null' in src) = 0 or position('c.viewers >= 5' in src) = 0
       or position('social.post_viewer_counts(v_visible)' in src) = 0
       or pg_get_function_result(f) <> 'TABLE(post_id uuid, viewers bigint)' then
      bad := bad || 'app_post_viewer_counts: visibility, the threshold or the answer''s shape is wrong'::text;
    end if;
    if not (select prosecdef from pg_proc where oid = f)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f), '{}')))
       or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
      bad := bad || 'app_post_viewer_counts: not owner-run with an empty search path, or callable by visitors, or not by members'::text;
    end if;
  end if;
  if to_regprocedure('social.post_viewer_counts(uuid[])') is null
     or has_function_privilege('authenticated', 'social.post_viewer_counts(uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'social.post_viewer_counts(uuid[])', 'EXECUTE') then
    bad := bad || 'social.post_viewer_counts: missing, or callable by members or visitors'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: viewer counts switch rules: %', bad;
  end if;
  raise notice 'PASS: viewer counts switch rules: other members'' posts are counted only while post_viewer_counts is on (now %), the author always gets their own, M2''s visibility and threshold of 5 hold, and only the founder changes the switch, with a recorded reason',
    case when (select enabled from ops.feature_switches where feature = 'post_viewer_counts') then 'on' else 'off' end;
end $$;

\else
\echo 'Skipped 053_viewer_counts_switch.sql: 20261231600000 is not applied here.'
\endif
