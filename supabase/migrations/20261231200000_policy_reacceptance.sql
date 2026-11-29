-- Existing members accept a new required document version in the app
-- (SP-GAM-003 Production release; founder decision of November 29, 2026).
-- Review guide: docs/policies/PUBLISHING.md, "A later version".
--
-- Terms of Service section 14: "If a change is material, we will ask you to
-- accept the new version before you continue." Until now acceptance was
-- recorded only at registration (20261229000000), so a member who joined
-- under an earlier version had no way to accept a later one. This adds that
-- step, and nothing else:
--
--   * public.app_my_policy_status(): for the signed-in member, the versions
--     currently required (ops.policy_requirements) and the documents whose
--     required version they haven't accepted yet;
--   * public.app_accept_current_policies(p_wording, p_versions): records the
--     member's acceptance of exactly the required versions they were shown,
--     in ops.policy_acceptances with source 'in_app' (never edited; removed
--     only with the account, like every acceptance).
--
-- The member app shows a full-screen step to any member with an outstanding
-- document, before anything else, until they accept (or sign out). While no
-- versions are required, nothing is outstanding and nothing changes.
-- Independent of the migrations held from member Production: it touches only
-- 20261229000000's table and creates two new functions.

alter table ops.policy_acceptances drop constraint policy_acceptances_source_check;
alter table ops.policy_acceptances add constraint policy_acceptances_source_check
  check (source in ('registration', 'in_app'));
comment on column ops.policy_acceptances.source is 'registration: accepted when signing up. in_app: an existing member accepted a later required version in the app (20261231200000).';

-- The required versions and, for the signed-in member, the documents still to accept.
create function public.app_my_policy_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  return pg_catalog.jsonb_build_object(
    'required', ops.required_policies(),
    'outstanding', coalesce((select pg_catalog.jsonb_agg(r.document order by r.document) from ops.policy_requirements r
                             where not exists (select 1 from ops.policy_acceptances a
                                               where a.user_id = v_uid and a.document = r.document and a.version = r.version)), '[]'::jsonb));
end;
$$;
comment on function public.app_my_policy_status() is 'Members: the member document versions currently required, and which of them the signed-in member has not accepted yet (20261231200000).';
revoke all on function public.app_my_policy_status() from public, anon;
grant execute on function public.app_my_policy_status() to authenticated;

-- Records the signed-in member's acceptance of the required versions they were
-- shown. Refused unless the versions given are exactly the required ones.
create function public.app_accept_current_policies(p_wording text, p_versions jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_wording is null or p_wording !~ '^[a-z0-9][a-z0-9._-]{0,31}$' or p_versions is null or pg_catalog.jsonb_typeof(p_versions) <> 'object' then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not exists (select 1 from ops.policy_requirements) then
    raise exception 'not_required' using errcode = 'P0001';
  end if;
  -- The member must have been shown exactly the versions now required.
  if exists (select 1 from ops.policy_requirements r where (p_versions ->> r.document) is distinct from r.version) then
    raise exception 'versions_changed' using errcode = 'P0001',
      detail = 'The required versions changed since the page was opened. Reload to see the current ones.';
  end if;
  insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
  select v_uid, r.document, r.version, p_wording, pg_catalog.now(), 'in_app'
  from ops.policy_requirements r
  where not exists (select 1 from ops.policy_acceptances a where a.user_id = v_uid and a.document = r.document and a.version = r.version)
  on conflict (user_id, document, version) do nothing;
  return public.app_my_policy_status();
end;
$$;
comment on function public.app_accept_current_policies(text, jsonb) is 'Members: accepts the currently required member document versions they were shown (all of them, exactly), recording each one not yet accepted in ops.policy_acceptances with source in_app (20261231200000).';
revoke all on function public.app_accept_current_policies(text, jsonb) from public, anon;
grant execute on function public.app_accept_current_policies(text, jsonb) to authenticated;
