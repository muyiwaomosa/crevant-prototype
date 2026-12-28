-- Staging-safe, read-only: SP-PRODUCT-007 Clique strip performance (20270130900000).
--   * social.posts.listable is not null, and agrees with social.post_listable_rule for every post (the triggers and
--     the backfill keep it);
--   * the rule and the three trigger functions are caller-run, with an empty search path, not callable by members;
--     the triggers are in place; posts_listable_by_author is the partial index on live listable posts;
--   * public.app_unseen_creators keeps its signature, owner-run stable form and grants, reads s.listable only behind
--     visual_first, keeps 20270130500000's query word for word for the switch off, and writes nothing;
--   * social.post_listable, which the other listings read, is unchanged (it still reads media, takes and the official
--     account, not the flag).
-- Catalog and table reads only. Skipped until 20270130900000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('social.post_listable_rule(uuid)') is not null as cf_applied \gset
\if :cf_applied

do $$
declare
  bad text[] := '{}';
  f text;
  ds text := pg_get_functiondef('public.app_unseen_creators()'::regprocedure);
  dh text := pg_get_functiondef('social.post_listable(uuid)'::regprocedure);
  n bigint;
begin
  if not exists (select 1 from pg_attribute a where a.attrelid = 'social.posts'::regclass and a.attname = 'listable' and a.attnotnull and not a.attisdropped) then
    bad := bad || 'social.posts.listable is missing or nullable'::text;
  end if;
  select count(*) into n from social.posts s where s.listable is distinct from social.post_listable_rule(s.id);
  if n > 0 then
    bad := bad || format('%s posts disagree with the rule', n);
  end if;
  foreach f in array array['social.post_listable_rule(uuid)', 'social.posts_listable_set()', 'social.reactions_listable_set()', 'social.official_listable_set()'] loop
    if (select prosecdef or not coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f::regprocedure) then
      bad := bad || format('%s is owner-run or has a search path', f);
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      bad := bad || format('%s is callable by members', f);
    end if;
  end loop;
  if (select count(*) from pg_trigger t where not t.tgisinternal and t.tgname in ('posts_listable', 'reactions_listable', 'official_listable')
        and t.tgrelid in ('social.posts'::regclass, 'social.reactions'::regclass, 'social.official_account'::regclass)) <> 3 then
    bad := bad || 'a listable trigger is missing'::text;
  end if;
  if coalesce((select pg_get_indexdef(to_regclass('social.posts_listable_by_author'))), '') !~ '\(author_id, created_at DESC\) WHERE \(\(deleted_at IS NULL\) AND listable\)' then
    bad := bad || 'posts_listable_by_author is not the partial index on live listable posts'::text;
  end if;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = 'public.app_unseen_creators()'::regprocedure)
     or has_function_privilege('anon', 'public.app_unseen_creators()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.app_unseen_creators()', 'EXECUTE') then
    bad := bad || 'app_unseen_creators is not owner-run and stable for members only'::text;
  end if;
  if position('if ops.feature_on(''visual_first'') then' in ds) = 0 or position('s.deleted_at is null and s.listable and' in ds) = 0
     or position('((select not ops.feature_on(''visual_first'')) or social.post_listable(s.id))' in ds) = 0
     or ds ~* '(insert\s+into|update\s|delete\s+from)' or ds ~* 'ledger|points_' then
    bad := bad || 'app_unseen_creators does not read the flag only behind visual_first, keep the switch-off query, or it writes'::text;
  end if;
  if position('listable' in replace(dh, 'post_listable', '')) > 0 or position('media_kind' in dh) = 0 or position('official_account' in dh) = 0 then
    bad := bad || 'social.post_listable changed'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: Clique strip performance: %', bad;
  end if;
  raise notice 'PASS: Clique strip performance: the stored flag agrees with the rule for every post, its rule and triggers are caller-run and not callable by members, the partial index is in place, and the strip reads it only while visual_first is on (off: 20270130500000''s query); social.post_listable is unchanged';
end $$;

\else
\echo 'SKIP: 142_sp007_clique_fast (20270130900000 not applied)'
\endif
