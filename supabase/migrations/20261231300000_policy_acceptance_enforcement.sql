-- Acceptance of the required member documents, enforced by the server
-- (SP-GAM-003 Production release; founder decision of November 29, 2026).
-- Review guide: docs/policies/PUBLISHING.md, "A later version".
--
-- 20261231200000 lets an existing member accept a later required version in
-- the app, and the app shows that step before anything else. The founder
-- decided the server enforces it too:
--
--   1. Ordinary member access. While a member has a required document version
--      they haven't accepted, social.current_member() refuses with
--      policies_not_accepted, so every member function (feed, posting,
--      following, comments, rewards, the Control Center) refuses until they
--      accept. Exempt, so the member can always accept or leave: seeing and
--      accepting the documents (app_my_policy_status,
--      app_accept_current_policies) and privacy requests, including deletion
--      (app_submit_member_request, app_my_member_requests,
--      app_withdraw_member_request, app_my_deletion_consequences). Account and
--      access checks (app_me, app_access_state, setup) never required it.
--      Those six get the member from social.current_member_policy_exempt(),
--      the identity checks of current_member without the acceptance check;
--      they are rewritten from their current definitions with only that call
--      changed, so nothing else in them changes. (A setting on the functions
--      would need a superuser, which a Supabase project doesn't give
--      migrations.)
--   2. Economic participation. sim.award, which every Connection Point passes
--      through (including awards that other members' actions trigger, such as
--      a verified share or a qualified referral), records nothing for a member
--      with an outstanding required version; the contribution is listed in
--      sim.unrewarded as policies_not_accepted and is never rewarded later.
--      The earlier award function is kept unchanged as sim.award_core.
--
-- Nothing changes while no versions are required, or for members who
-- accepted every required version. Existing records, points and balances are
-- untouched. Independent of the migrations held from member Production.

-- Whether a member has a required document version they haven't accepted.
create function ops.policies_outstanding(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_member is not null and exists (
    select 1 from ops.policy_requirements r
    where not exists (select 1 from ops.policy_acceptances a
                      where a.user_id = p_member and a.document = r.document and a.version = r.version));
$$;
comment on function ops.policies_outstanding(uuid) is 'Whether the member has a required member document version they have not accepted (20261231300000). Server use only.';
revoke all on function ops.policies_outstanding(uuid) from public, anon, authenticated;

-- 1. Ordinary member access.
-- The identity checks of social.current_member exactly as 20261122000000
-- wrote them, without the acceptance check.
create function social.current_member_policy_exempt()
returns uuid
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := social.current_access();
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = v_uid and p.username is not null and p.display_name is not null
  ) then
    raise exception 'profile_incomplete' using errcode = 'P0001', detail = 'Choose a username and display name first.';
  end if;
  return v_uid;
end;
$$;
comment on function social.current_member_policy_exempt() is 'The signed-in member, without the document acceptance check (20261231300000). Used only by the functions that let a member accept the required documents or make a privacy or deletion request.';
revoke all on function social.current_member_policy_exempt() from public, anon, authenticated;
grant execute on function social.current_member_policy_exempt() to service_role;

create or replace function social.current_member()
returns uuid
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member_policy_exempt();
begin
  -- 20261231300000: a required document version not yet accepted.
  if ops.policies_outstanding(v_uid) then
    raise exception 'policies_not_accepted' using errcode = 'P0001',
      detail = 'Please accept the updated Splitpost terms and policies to continue.';
  end if;
  return v_uid;
end;
$$;

-- The six exempt functions, rewritten from their current definitions with the
-- one call changed.
do $$
declare
  f regprocedure;
  d text;
begin
  foreach f in array array['public.app_my_policy_status()', 'public.app_accept_current_policies(text, jsonb)',
                           'public.app_submit_member_request(text, text)', 'public.app_my_member_requests()',
                           'public.app_withdraw_member_request(bigint)', 'public.app_my_deletion_consequences()']::regprocedure[] loop
    d := pg_catalog.pg_get_functiondef(f);
    if (length(d) - length(replace(d, 'social.current_member()', ''))) <> length('social.current_member()') then
      raise exception 'expected exactly one call of social.current_member() in %', f;
    end if;
    execute replace(d, 'social.current_member()', 'social.current_member_policy_exempt()');
  end loop;
end $$;

-- 2. Economic participation: no Connection Points before acceptance.
alter table sim.unrewarded drop constraint unrewarded_reason_check;
alter table sim.unrewarded add constraint unrewarded_reason_check
  check (reason in ('daily_limit', 'daily_issuance_limit', 'creator_daily_limit', 'duplicate_comment',
                    'repetitive_post', 'already_rewarded', 'policies_not_accepted'));

alter function sim.award(uuid, text, text, uuid, uuid) rename to award_core;
comment on function sim.award_core(uuid, text, text, uuid, uuid) is 'The award rules of 20261230000000, unchanged. Called only through sim.award (20261231300000), which first checks the member accepted every required document version.';

create function sim.award(p_member uuid, p_action text, p_key text, p_creator uuid, p_post uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if ops.policies_outstanding(p_member) then
    insert into sim.unrewarded (source_key, member_id, action, post_id, creator_id, reason, rule_version)
    values (p_key, p_member, p_action, p_post, p_creator, 'policies_not_accepted',
            coalesce((select s.rule_version from sim.reward_settings s where s.id), 'unknown'))
    on conflict (source_key) do nothing;
    return;
  end if;
  perform sim.award_core(p_member, p_action, p_key, p_creator, p_post);
end;
$$;
comment on function sim.award(uuid, text, text, uuid, uuid) is 'Every Connection Point passes here (20261231300000): a member with a required document version not yet accepted earns nothing (recorded as policies_not_accepted); otherwise sim.award_core applies the award rules.';
revoke all on function sim.award(uuid, text, text, uuid, uuid) from public, anon, authenticated;
revoke all on function sim.award_core(uuid, text, text, uuid, uuid) from public, anon, authenticated;
