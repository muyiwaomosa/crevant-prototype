-- Staging-safe, read-only: SP-MVP-EXT-001 stream A (foundations),
-- 20270104000000: the versioned taxonomy. Catalog reads only (whether a
-- version is active is reported, not required). Skipped until applied.
--
-- Proves: the taxonomy schema is reachable by no member or visitor; its
-- tables are changed only by its owner-run functions (nodes and mappings
-- are never deleted, a release never changes, the change record is append
-- only); at most one version is active; interests map to social.topics by
-- slug and social.topics is unchanged; members read only the active version
-- and only while focus_areas or creator_profiles is on; loading, activating
-- and editing are founder only, with a reason, through owner-run functions
-- nobody else can call.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_taxonomy()') is not null as taxonomy_applied \gset
\if :taxonomy_applied

do $$
declare
  bad text[] := '{}';
  f text;
  t text;
  src text;
begin
  -- The schema and tables: no member or visitor access at all.
  if has_schema_privilege('anon', 'taxonomy', 'USAGE') or has_schema_privilege('authenticated', 'taxonomy', 'USAGE') then
    bad := bad || 'members or visitors can use the taxonomy schema'::text;
  end if;
  foreach t in array array['taxonomy.versions', 'taxonomy.nodes', 'taxonomy.mappings', 'taxonomy.changes'] loop
    if to_regclass(t) is null then
      bad := bad || (t || ' is missing');
      continue;
    end if;
    if has_table_privilege('anon', t, 'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated', t, 'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('service_role', t, 'INSERT,UPDATE,DELETE,TRUNCATE') then
      bad := bad || (t || ' can be changed, or read by members, directly');
    end if;
  end loop;
  -- Integrity: guarded nodes, versions and mappings, an append-only change record, one active version.
  foreach t in array array['taxonomy.versions', 'taxonomy.nodes', 'taxonomy.mappings'] loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = t::regclass and not g.tgisinternal and g.tgfoid = 'taxonomy.guard()'::regprocedure) then
      bad := bad || (t || ' is not guarded');
    end if;
  end loop;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'taxonomy.changes'::regclass and not g.tgisinternal
                 and g.tgfoid = 'ops.history_append_only()'::regprocedure) then
    bad := bad || 'taxonomy.changes is not append only'::text;
  end if;
  if not exists (select 1 from pg_index i where i.indrelid = 'taxonomy.versions'::regclass and i.indisunique
                 and pg_get_expr(i.indpred, i.indrelid) ~ 'status = ''active''') then
    bad := bad || 'more than one version can be active'::text;
  end if;
  if (select count(*) from taxonomy.versions where status = 'active') > 1 then
    bad := bad || 'more than one version is active'::text;
  end if;
  if not exists (select 1 from pg_constraint c where c.conrelid = 'taxonomy.nodes'::regclass and c.contype = 'f'
                 and c.confrelid = 'social.topics'::regclass) then
    bad := bad || 'interests do not map to social.topics by slug'::text;
  end if;
  if exists (select 1 from pg_trigger g where g.tgrelid = 'social.topics'::regclass and not g.tgisinternal and g.tgname ~ 'taxonomy')
     or exists (select 1 from pg_attribute a where a.attrelid = 'social.topics'::regclass and a.attnum > 0 and a.attname ~ 'taxonomy|node') then
    bad := bad || 'social.topics was changed'::text;
  end if;

  -- The core functions: owner-run, empty search path, nobody else calls them.
  foreach f in array array['taxonomy.load_version(jsonb, text, text)', 'taxonomy.activate_version(bigint, text, text)',
                           'taxonomy.edit_node(bigint, text, jsonb, text, text)', 'taxonomy.guard()'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
    elsif has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE')
          or has_function_privilege('service_role', f, 'EXECUTE')
          or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))
                  or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))) then
      bad := bad || (f || ': callable by others, or without an empty search path');
    end if;
  end loop;
  if position('reason_required' in (select prosrc from pg_proc where oid = 'taxonomy.load_version(jsonb, text, text)'::regprocedure)) = 0
     or position('reason_required' in (select prosrc from pg_proc where oid = 'taxonomy.activate_version(bigint, text, text)'::regprocedure)) = 0
     or position('reason_required' in (select prosrc from pg_proc where oid = 'taxonomy.edit_node(bigint, text, jsonb, text, text)'::regprocedure)) = 0 then
    bad := bad || 'a taxonomy change can be made without a reason'::text;
  end if;

  -- The member read and the founder functions.
  src := (select prosrc from pg_proc where oid = 'public.app_taxonomy()'::regprocedure);
  if position('social.current_member()' in src) = 0 or position('taxonomy.active_version()' in src) = 0
     or position('ops.feature_on(''focus_areas'')' in src) = 0 or position('ops.feature_on(''creator_profiles'')' in src) = 0 then
    bad := bad || 'app_taxonomy: not members only, not the active version, or not behind the switches'::text;
  end if;
  foreach f in array array['public.app_taxonomy()', 'public.app_founder_taxonomy_versions()', 'public.app_founder_taxonomy_version(bigint)',
                           'public.app_founder_taxonomy_changes(bigint)', 'public.app_founder_taxonomy_load(jsonb, text)',
                           'public.app_founder_taxonomy_activate(bigint, text)', 'public.app_founder_taxonomy_edit(bigint, text, jsonb, text)'] loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
    elsif not (select prosecdef from pg_proc where oid = f::regprocedure)
          or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))
                  or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}')))
          or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
          or (f ~ 'founder' and position('social.current_founder()' in (select prosrc from pg_proc where oid = f::regprocedure)) = 0) then
      bad := bad || (f || ': not founder (or member) only, or not owner-run with an empty search path');
    end if;
  end loop;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: taxonomy foundation: %', bad;
  end if;
  raise notice 'PASS: taxonomy foundation: active version is %; the schema is unreachable by members and visitors; nodes and mappings are never deleted, releases never change and the change record is append only; at most one version is active; interests map to social.topics by slug, which is unchanged; members read only the active version while focus_areas or creator_profiles is on; loading, activating and editing are founder only, with a reason',
    coalesce((select release from taxonomy.versions where status = 'active'), 'none');
end $$;

\else
\echo 'Skipped 059_taxonomy_foundation.sql: 20270104000000 is not applied here.'
\endif
