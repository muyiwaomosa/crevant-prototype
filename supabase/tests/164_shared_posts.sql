-- Staging-safe, read-only: shared posts people without an account can open, and pictures on notifications (20270206000000).
--   * both new functions answer the Edge Functions only (service_role), owner-run with an empty search path;
--   * a shared post keeps every gate: the project-wide switch, the creator's documents (Privacy Notice 1.10 and Terms 1.2, or later) and choice, membership, not
--     deleted, hidden or reported, the limits;
--   * nothing reads counts, comments, the Clique or anything economic.
-- Reads only. Skipped until 20270206000000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.svc_public_post(uuid, text, boolean)') is not null as shared_posts_applied \gset
\if :shared_posts_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  d text;
  part text;
begin
  foreach f in array array['public.svc_public_post(uuid, text, boolean)'::regprocedure, 'public.svc_push_pictures(uuid[])'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or not has_function_privilege('service_role', f, 'EXECUTE') then
      bad := bad || format('%s does not answer only the Edge Functions', f);
    end if;
    d := (select prosrc from pg_proc where oid = f);
    if d ~* '(\msim\.|\mads\.|clique|points|ledger|loyalty|award|balance|likes|social\.comments|follows)' then
      bad := bad || format('%s reads something it has no use for', f);
    end if;
  end loop;
  foreach f in array array['public.svc_public_post(uuid, text, boolean)'::regprocedure, 'public.app_public_post(uuid, text)'::regprocedure] loop
    d := (select prosrc from pg_proc where oid = f);
    foreach part in array array['ops.public_preview_settings', 'social.visible_members', 's.deleted_at is null', 'ops.content_reports',
                                'social.preview_optouts', 'rate_limited', 'ops.preview_notice_accepted(s.author_id)'] loop
      if position(part in d) = 0 then bad := bad || format('%s lost a safeguard: %s', f, part); end if;
    end loop;
  end loop;
  if position('s.hidden_at is null' in (select prosrc from pg_proc where oid = 'public.svc_public_post(uuid, text, boolean)'::regprocedure)) = 0 then
    bad := bad || 'a hidden post could be opened'::text;
  end if;
  if has_function_privilege('authenticated', 'ops.preview_notice_accepted(uuid)', 'EXECUTE') or has_function_privilege('anon', 'ops.preview_notice_accepted(uuid)', 'EXECUTE') then
    bad := bad || 'members can ask which notice someone accepted'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: shared posts: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: shared posts: the two functions answer the Edge Functions only, every safeguard stands, nothing economic is read (previews now %)',
    case when (select enabled from ops.public_preview_settings where id) then 'on' else 'off' end;
end $$;

\else
\echo 'SKIP: 164_shared_posts.sql (20270206000000 not applied)'
\endif
