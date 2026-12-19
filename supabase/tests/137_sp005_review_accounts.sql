-- Staging-safe, read-only: SP-PRODUCT-005 Staging review data registry (20270130300000).
--   * ops.review_accounts and ops.review_waitlist_entries have RLS on and no privilege for any client role, and a
--     guard trigger on insert and update; ops.is_review_account(uuid) and ops.is_review_waitlist_entry(uuid) are
--     owner-only (no client role, not even service_role, can run them), security definer, stable, with an empty
--     search path, and read their registry alone;
--   * analytics.class_for, analytics.reporting_class, analytics.connection_pairs, ops.connections and
--     sim.settlement_candidates test the registry beside the tester test;
--   * data: on member Production (env_identity.marker) both registries are empty; no registered account is the
--     founder, an administrator, a tester, a managed or the official account; every registered account is counted
--     as a test account (analytics.class_for), is a class 3 actor and has no settlement entry; every registered
--     account's sign-in email and every registered application's and its invitation's email is a reserved .invalid
--     address (nothing can ever be delivered to a review member or applicant);
--   * data: no registered account is left out of Champions by the registry (ops.champions_excluded does not read it).
-- Catalog reads and counts. Skipped until 20270130300000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('ops.is_review_account(uuid)') is not null as sp005_review_accounts_applied \gset
\if :sp005_review_accounts_applied

do $$
declare
  bad text[] := '{}';
  t text;
  f regprocedure;
  src text;
begin
  foreach t in array array['ops.review_accounts', 'ops.review_waitlist_entries'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass)
       or exists (select 1 from information_schema.role_table_grants g
                  where g.table_schema || '.' || g.table_name = t and g.grantee in ('public', 'anon', 'authenticated', 'service_role'))
       or not exists (select 1 from pg_trigger g where g.tgrelid = t::regclass and not g.tgisinternal
                      and g.tgfoid = 'ops.review_registry_guard()'::regprocedure) then
      bad := bad || format('%s is not owner-only with its guard', t);
    end if;
  end loop;
  foreach f in array array['ops.is_review_account(uuid)'::regprocedure, 'ops.is_review_waitlist_entry(uuid)'::regprocedure,
                           'ops.review_registry_guard()'::regprocedure] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or has_function_privilege('service_role', f, 'EXECUTE')
       or not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
      bad := bad || format('%s is not owner-only with an empty search path', f);
    end if;
  end loop;
  if (select provolatile from pg_proc where oid = 'ops.is_review_account(uuid)'::regprocedure) <> 's'
     or position('ops.review_accounts' in (select prosrc from pg_proc where oid = 'ops.is_review_account(uuid)'::regprocedure)) = 0
     or position('ops.review_waitlist_entries' in (select prosrc from pg_proc where oid = 'ops.is_review_waitlist_entry(uuid)'::regprocedure)) = 0
     or position('env_identity.marker' in (select prosrc from pg_proc where oid = 'ops.review_registry_guard()'::regprocedure)) = 0 then
    bad := bad || 'a registry helper does not read its registry, or the guard does not refuse member Production'::text;
  end if;

  -- Counted apart.
  foreach f in array array['analytics.class_for(uuid)'::regprocedure, 'analytics.reporting_class(uuid,uuid)'::regprocedure,
                           'analytics.connection_pairs(timestamptz,timestamptz)'::regprocedure,
                           'ops.connections(timestamptz,timestamptz)'::regprocedure,
                           'sim.settlement_candidates(timestamptz,uuid)'::regprocedure] loop
    src := (select prosrc from pg_proc where oid = f);
    if position('ops.is_review_account(' in src) = 0 then
      bad := bad || format('%s does not count review accounts apart', f);
    end if;
  end loop;
  if position('ops.is_review_account(' in (select prosrc from pg_proc where oid = 'ops.champions_excluded(uuid)'::regprocedure)) > 0 then
    bad := bad || 'ops.champions_excluded reads the review registry'::text;
  end if;

  -- Data.
  if to_regclass('env_identity.marker') is not null
     and (exists (select 1 from ops.review_accounts) or exists (select 1 from ops.review_waitlist_entries)) then
    bad := bad || 'a review registry holds rows on member Production'::text;
  end if;
  if exists (select 1 from ops.review_accounts r
             where exists (select 1 from ops.member_access a where a.user_id = r.user_id and a.cohort in ('founder', 'tester'))
                or exists (select 1 from ops.admins x where x.user_id = r.user_id)
                or ops.is_managed(r.user_id) or social.is_official(r.user_id)) then
    bad := bad || 'a registered review account is the founder, an administrator, a tester, a managed or the official account'::text;
  end if;
  if exists (select 1 from ops.review_accounts r
             where analytics.class_for(r.user_id) <> 'test' or analytics.reporting_class(r.user_id, null) <> 3
                or exists (select 1 from sim.settlement_entries e join sim.loyalty_ledger l on e.ledger = 'loyalty' and l.id = e.entry_id
                           where l.member_id = r.user_id)
                or exists (select 1 from sim.settlement_entries e join sim.points_ledger l on e.ledger = 'legacy' and l.id = e.entry_id
                           where l.member_id = r.user_id)) then
    bad := bad || 'a registered review account is counted as a genuine member or has a settlement entry'::text;
  end if;
  if exists (select 1 from ops.review_accounts r join auth.users u on u.id = r.user_id where u.email is not null and u.email !~ '\.invalid$')
     or exists (select 1 from ops.review_waitlist_entries r join ops.waitlist w on w.id = r.entry_id where w.email !~ '\.invalid$')
     or exists (select 1 from ops.review_waitlist_entries r join ops.waitlist_review w on w.waitlist_id = r.entry_id where w.email !~ '\.invalid$')
     or exists (select 1 from ops.review_waitlist_entries r join ops.invitations i on i.waitlist_id = r.entry_id where i.email !~ '\.invalid$') then
    bad := bad || 'a registered review account, application or invitation has a deliverable email address'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005 review accounts: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005 review accounts: registries owner-only with their guard, helpers owner-only; class, reporting class, connections and settlement count review accounts apart, Champions exclusions untouched; no registered founder, administrator, tester, managed or official account; every registered account a test account with no settlement; every review email .invalid (% accounts, % applications)',
    (select count(*) from ops.review_accounts), (select count(*) from ops.review_waitlist_entries);
end $$;

\else
\echo 'SKIP: 137_sp005_review_accounts.sql (20270130300000 not applied)'
\endif
