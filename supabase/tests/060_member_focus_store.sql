-- Staging-safe, read-only: SP-MVP-EXT-001 stream A (foundations),
-- 20270104100000: the private member focus store, behind the focus_areas
-- switch. Catalog reads only (the switch's state is reported, not
-- required). Skipped until applied.
--
-- Proves: the focus schema is reachable by nobody but its owner (not
-- members, visitors or the service key, so no edge function, ads,
-- classification, creator insights or Home code can read it); NO function
-- or view in the database reads it except the eight member functions (own
-- data only), the focus schema's own helpers and the restore function;
-- every row belongs to a member and goes when the account goes; removals
-- and pauses reach the deletion register; the setters are behind the
-- switch and rate limited (setting intents, once superseded by
-- 20270116000000, refuses and writes nothing instead).

\set ON_ERROR_STOP on
select to_regprocedure('public.app_my_focus()') is not null as focus_store_applied \gset
\if :focus_store_applied

do $$
declare
  bad text[] := '{}';
  f text;
  t text;
  src text;
  members text[] := array['public.app_my_focus()', 'public.app_set_focus_intents(text[])', 'public.app_set_focus_areas(jsonb)',
                          'public.app_remove_focus_area(text)', 'public.app_grant_focus_consent(text, text)',
                          'public.app_withdraw_focus_consent(text)', 'public.app_clear_my_focus()', 'public.app_set_focus_paused(boolean)'];
  readers text[];
  allowed oid[];
  -- How a function or view source is read: comments removed, then any "focus." reference.
  pat constant text := '\mfocus\.';
begin
  if not exists (select 1 from ops.feature_switches where feature = 'focus_areas') then
    bad := bad || 'the focus_areas switch is missing'::text;
  end if;

  -- Nobody but the owner reaches the schema or its tables.
  foreach t in array array['anon', 'authenticated', 'service_role'] loop
    if has_schema_privilege(t, 'focus', 'USAGE') or has_schema_privilege(t, 'focus', 'CREATE') then
      bad := bad || (t || ' can use the focus schema');
    end if;
  end loop;
  for t in select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'focus' and c.relkind in ('r', 'v', 'm', 'S', 'p') loop
    if has_table_privilege('anon', t, 'SELECT') or has_table_privilege('authenticated', t, 'SELECT') or has_table_privilege('service_role', t, 'SELECT')
       or (t !~ '_seq$' and (has_table_privilege('anon', t, 'INSERT,UPDATE,DELETE') or has_table_privilege('authenticated', t, 'INSERT,UPDATE,DELETE')
                             or has_table_privilege('service_role', t, 'INSERT,UPDATE,DELETE'))) then
      bad := bad || (t || ' is reachable directly');
    end if;
  end loop;
  -- Every row is a member's and goes with the account.
  foreach t in array array['focus.member_intents', 'focus.member_selections', 'focus.member_consents', 'focus.member_settings'] loop
    if to_regclass(t) is null then
      bad := bad || (t || ' is missing');
    elsif not exists (select 1 from pg_constraint c where c.conrelid = t::regclass and c.contype = 'f' and c.confrelid = 'public.profiles'::regclass
                      and c.confdeltype = 'c')
          or not (select relrowsecurity from pg_class where oid = t::regclass) then
      bad := bad || (t || ': not deleted with the account, or row security off');
    end if;
  end loop;
  -- Removals and pauses reach the deletion register (the member id only).
  foreach t in array array['focus.member_intents', 'focus.member_selections', 'focus.member_consents'] loop
    if not exists (select 1 from pg_trigger g where g.tgrelid = t::regclass and not g.tgisinternal and g.tgfoid = 'focus.register_removal()'::regprocedure) then
      bad := bad || (t || ': a removal is not registered');
    end if;
  end loop;
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'focus.member_settings'::regclass and not g.tgisinternal and g.tgfoid = 'focus.register_pause()'::regprocedure)
     or position('''focus_areas''' in (select prosrc from pg_proc where oid = 'focus.register_removal()'::regprocedure)) = 0
     or pg_get_constraintdef((select oid from pg_constraint where conname = 'deletion_register_kind_check' and conrelid = 'ops.deletion_register'::regclass)) !~ '''focus_areas''' then
    bad := bad || 'pausing is not registered, or the deletion register does not take focus_areas'::text;
  end if;
  if has_function_privilege('service_role', 'ops.reapply_focus_deletions(jsonb, timestamptz)', 'EXECUTE')
     or has_function_privilege('authenticated', 'ops.reapply_focus_deletions(jsonb, timestamptz)', 'EXECUTE') then
    bad := bad || 'the restore function is callable by members or the service key'::text;
  end if;

  -- The member functions: members only, own data only, owner-run with an empty search path.
  foreach f in array members loop
    if to_regprocedure(f) is null then
      bad := bad || (f || ' is missing');
      continue;
    end if;
    src := (select prosrc from pg_proc where oid = f::regprocedure);
    if not (select prosecdef from pg_proc where oid = f::regprocedure)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f::regprocedure), '{}')))
       or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or position('social.current_member()' in src) = 0
       or pg_get_function_identity_arguments(f::regprocedure) ~ 'uuid' then
      bad := bad || (f || ': not members only, own data only, or not owner-run with an empty search path');
    end if;
    -- Once superseded by app_set_member_introduction (20270116000000), setting intents always refuses and writes
    -- nothing: that needs no switch or rate limit (check 082 proves it).
    if f ~ 'app_set_focus_(intents|areas)|app_grant_focus_consent'
       and not (f = 'public.app_set_focus_intents(text[])' and position('raise exception ''superseded''' in src) > 0 and src !~* '(insert|delete|update)\s')
       and (position('ops.feature_on(''focus_areas'')' in src) = 0
       or position('social.content_rate_check(v_uid, array[''focus_setting''], 60)' in src) = 0) then
      bad := bad || (f || ': not behind the switch, or not rate limited');
    end if;
  end loop;
  if position('focus.needs_consent' in (select prosrc from pg_proc where oid = 'public.app_set_focus_areas(jsonb)'::regprocedure)) = 0 then
    bad := bad || 'app_set_focus_areas: sensitive dimensions don''t need consent'::text;
  end if;

  -- The isolation guarantee. Self-test first: the reading finds a reference and ignores comments.
  if regexp_replace(regexp_replace('select 1 -- from focus.member_selections', '--[^\n]*', '', 'g'), '/\*.*?\*/', '', 'g') ~ pat
     or regexp_replace(regexp_replace('select 1 /* focus.member_intents */', '--[^\n]*', '', 'g'), '/\*.*?\*/', '', 'g') ~ pat
     or not (regexp_replace(regexp_replace('select x from focus.member_selections', '--[^\n]*', '', 'g'), '/\*.*?\*/', '', 'g') ~ pat)
     or not ('select x from "focus".member_selections' ~ '\m"?focus"?\.') or 'select refocus.x' ~ pat then
    bad := bad || 'the isolation check can''t tell a reference from a comment'::text;
  end if;
  -- 20270108000000 (A2) adds the optional introduction's setter (check 067).
  if to_regprocedure('public.app_set_member_introduction(text[])') is not null then
    members := members || 'public.app_set_member_introduction(text[])'::text;
  end if;
  allowed := array(select to_regprocedure(m)::oid from unnest(members) m) || 'ops.reapply_focus_deletions(jsonb, timestamptz)'::regprocedure::oid;
  -- SP-MVP-EXT-001 stream D (20270111000000): Discover's one reader of the focus store, behind the
  -- focus_areas switch, the pause and consent (checked in 073); server only, never ads (074).
  if to_regprocedure('discover.focus_selections(uuid)') is not null then
    allowed := allowed || 'discover.focus_selections(uuid)'::regprocedure::oid;
  end if;
  -- SP-MVP-EXT-001 round 3 stream T (20270112000000): the member's own access copy (signed-in member only) and the
  -- consent trigger on focus selections (checked in 077).
  if to_regprocedure('public.app_my_personalisation_copy()') is not null then
    allowed := allowed || 'public.app_my_personalisation_copy()'::regprocedure::oid || 'focus.require_high_consent()'::regprocedure::oid;
  end if;
  -- Integration 3 (20270112000000): Discover's second reader, the active consents behind the same guards
  -- (checked in 077), which gates consent-required aspirations.
  if to_regprocedure('discover.focus_consents(uuid)') is not null then
    allowed := allowed || 'discover.focus_consents(uuid)'::regprocedure::oid;
  end if;
  readers := array(
    select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema', 'focus')
      and p.prolang not in (select l.oid from pg_language l where l.lanname in ('internal', 'c'))
      and not (p.oid = any (allowed))
      and regexp_replace(regexp_replace(coalesce(p.prosrc, ''), '--[^\n]*', '', 'g'), '/\*.*?\*/', '', 'g') ~ '\m"?focus"?\.'
    union all
    select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('v', 'm') and n.nspname not in ('pg_catalog', 'information_schema', 'focus')
      and pg_get_viewdef(c.oid) ~ '\m"?focus"?\.'
    union all
    select pol.polname || ' on ' || pol.polrelid::regclass::text from pg_policy pol
    where pg_get_expr(pol.polqual, pol.polrelid) ~ '\m"?focus"?\.' or pg_get_expr(pol.polwithcheck, pol.polrelid) ~ '\m"?focus"?\.');
  if cardinality(readers) > 0 then
    bad := bad || ('the focus store is read outside its own functions by: ' || array_to_string(readers, ', '));
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: member focus store: %', bad;
  end if;
  raise notice 'PASS: member focus store: switch focus_areas is %; nobody but the owner reaches the schema (not members, visitors or the service key, so no edge function, ads, classification, creator insights or Home code); no function, view or policy reads it except its eight member functions (own data only, setters behind the switch and rate limited), the restore function and Discover''s guarded reader (when 20270111000000 is applied); rows go with the account; removals and pauses reach the deletion register',
    case when (select enabled from ops.feature_switches where feature = 'focus_areas') then 'ON' else 'off' end;
end $$;

\else
\echo 'Skipped 060_member_focus_store.sql: 20270104100000 is not applied here.'
\endif
