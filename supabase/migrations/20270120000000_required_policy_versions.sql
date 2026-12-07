-- SP-ACT-001 Release 1, R1.9: the permanent policy safeguard (founder
-- decision D13, December 6, 2026; docs/sp-act-001/DECISIONS.md).
--
-- On December 5, 2026 the app was deployed with new texts while member
-- Production still required the earlier versions
-- (docs/sp-ux-003/PRODUCTION-ACCEPTANCE.md, section 4). The app offered only
-- the versions it published, so members owing an acceptance were stuck and
-- sign-ups were refused until the founder required the new ones.
--
-- From now on the app keeps the earlier published texts and offers whichever
-- version the database requires, so the deploy and the requirement can happen
-- in either order. Signed-in accounts already read the required versions
-- (app_my_policy_status, app_joining_status). Registration happens before
-- there is an account, so it needs the same read for visitors:
--
--   public.app_required_policies(): the versions currently required
--   (ops.required_policies(), the same object the account creation hook
--   checks), as {"terms": "1.0-interim", ...}, or null while none are
--   required. Callable by visitors and signed-in accounts. It answers only
--   what the register page already shows (the version of each document) and
--   reads nothing else: no member, count or personal data.
--
-- Changes nothing that exists and stores nothing. Independent of every other
-- migration: it only reads ops.required_policies (20261229000000).

create function public.app_required_policies()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select ops.required_policies();
$$;
comment on function public.app_required_policies() is 'Visitors and members: the member document versions currently required (ops.required_policies), or null while none are. Lets the register page offer the required version of each document (SP-ACT-001 R1.9, 20270120000000).';
revoke all on function public.app_required_policies() from public;
grant execute on function public.app_required_policies() to anon, authenticated;
