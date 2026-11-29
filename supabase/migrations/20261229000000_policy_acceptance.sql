-- Member policy acceptance, enforced and recorded on the server (controlled
-- early access; founder decisions of November 29, 2026). Review guide:
-- docs/policies/PUBLISHING.md.
--
-- Inactive until the founder sets the required versions, after counsel has
-- approved the documents and they are published in the app. Until then
-- nothing changes: every sign-up and every membership is handled exactly as
-- before.
--
-- 1. Required versions. ops.policy_requirements holds the version of each
--    member document (Terms of Use, Member Privacy Notice, Community
--    Standards, Rewards Rules) that a new member must accept. Empty means not
--    required. ops.set_policy_requirements (SQL Editor only) sets all four at
--    once, or clears them; every change is recorded (append-only).
-- 2. Sign-up. The account creation hook (its 20261130000000 body, plus one
--    check) refuses a sign-up that doesn't carry acceptance of exactly the
--    required versions (user metadata policies_accepted, sent by
--    /register beside the 18+ confirmation).
-- 3. Membership. A trigger on ops.member_access refuses any new membership
--    while versions are required unless the account accepted them, whatever
--    path grants it (the registration claim or anything else); only the
--    launch founder is exempt. It records the acceptance first:
--    ops.policy_acceptances keeps the member, each document and version, the
--    wording shown, and when they accepted (the sign-up the hook accepted).
--    Never edited; removed only with the account.
--
-- Existing members are not affected (they already hold membership). Asking
-- them to accept a later version is a separate decision.
--
-- Independent of the migrations held from member Production (20261223000000
-- to 20261227000000): none of them defines or replaces the hook or anything
-- here. Listed in supabase/members-independent-migrations.txt.

-- ---------------------------------------------------------------------------
-- 1. Required versions

create table ops.policy_requirements (
  document  text primary key check (document in ('terms', 'privacy', 'standards', 'rewards')),
  version   text not null check (version ~ '^[1-9][0-9]{0,3}\.[0-9]{1,4}(-[a-z0-9]{1,16})?$'),
  set_at    timestamptz not null default pg_catalog.now(),
  set_by    text not null
);
comment on table ops.policy_requirements is 'The member document versions a new member must accept: all four, or none (not required). Changed only through ops.set_policy_requirements.';
alter table ops.policy_requirements enable row level security;
revoke all on table ops.policy_requirements from public, anon, authenticated;

create table ops.policy_requirement_events (
  id               bigint generated always as identity primary key,
  changed_at       timestamptz not null default pg_catalog.now(),
  changed_by       text not null,
  reason           text not null,
  before_versions  jsonb,
  after_versions   jsonb,
  db_session_user  text not null default session_user
);
comment on table ops.policy_requirement_events is 'Every change to the required member document versions. Append-only.';
alter table ops.policy_requirement_events enable row level security;
revoke all on table ops.policy_requirement_events from public, anon, authenticated;
create trigger policy_requirement_events_no_update
before update or delete on ops.policy_requirement_events
for each row execute function ops.history_append_only();

-- The required versions as {"terms": "1.0", ...}, or null while none are required.
create function ops.required_policies()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_object_agg(r.document, r.version) from ops.policy_requirements r;
$$;
revoke all on function ops.required_policies() from public, anon, authenticated;

-- Sets the four required versions, or with four nulls clears them: the
-- founder, in the SQL Editor, once the documents are approved and published.
create function ops.set_policy_requirements(
  p_actor text, p_terms text, p_privacy text, p_standards text, p_rewards text, p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_given int := (p_terms is not null)::int + (p_privacy is not null)::int + (p_standards is not null)::int + (p_rewards is not null)::int;
begin
  if p_actor is null or char_length(pg_catalog.btrim(p_actor)) not between 1 and 100 or strpos(p_actor, '@') > 0 then
    raise exception 'actor_required' using errcode = 'P0001', detail = 'Give a label for who is making the change (no email address).';
  end if;
  if p_reason is null or char_length(pg_catalog.btrim(p_reason)) not between 1 and 500 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  if v_given not in (0, 4) then
    raise exception 'all_four_required' using errcode = 'P0001', detail = 'Give a version for all four documents, or none to stop requiring them.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('splitpost:policy_requirements'));
  v_before := ops.required_policies();
  delete from ops.policy_requirements;
  if v_given = 4 then
    insert into ops.policy_requirements (document, version, set_by) values
      ('terms', p_terms, p_actor), ('privacy', p_privacy, p_actor),
      ('standards', p_standards, p_actor), ('rewards', p_rewards, p_actor);
  end if;
  v_after := ops.required_policies();
  insert into ops.policy_requirement_events (changed_by, reason, before_versions, after_versions)
  values (p_actor, pg_catalog.btrim(p_reason), v_before, v_after);
  return v_after;
end;
$$;
comment on function ops.set_policy_requirements(text, text, text, text, text, text) is 'Founder only (SQL Editor): the member document versions every new member must accept, all four at once, or none. Recorded in ops.policy_requirement_events.';
revoke all on function ops.set_policy_requirements(text, text, text, text, text, text) from public, anon, authenticated;

-- Whether sign-up metadata accepts exactly the required versions (true while none are required).
create function ops.policies_accepted(p_meta jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from ops.policy_requirements)
      or (coalesce(p_meta -> 'policies_accepted' ->> 'wording', '') ~ '^[a-z0-9][a-z0-9._-]{0,31}$'
          and not exists (select 1 from ops.policy_requirements r
                          where (p_meta -> 'policies_accepted' ->> r.document) is distinct from r.version));
$$;
revoke all on function ops.policies_accepted(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Acceptances

create table ops.policy_acceptances (
  id               bigint generated always as identity primary key,
  user_id          uuid not null references auth.users (id) on delete cascade,
  document         text not null check (document in ('terms', 'privacy', 'standards', 'rewards')),
  version          text not null,
  wording_version  text not null check (wording_version ~ '^[a-z0-9][a-z0-9._-]{0,31}$'),
  accepted_at      timestamptz not null,
  recorded_at      timestamptz not null default pg_catalog.now(),
  source           text not null check (source in ('registration')),
  unique (user_id, document, version)
);
comment on table ops.policy_acceptances is 'Each member document version a member accepted, with the wording shown and when (the sign-up the account creation hook accepted). Never edited; removed only with the account.';
alter table ops.policy_acceptances enable row level security;
revoke all on table ops.policy_acceptances from public, anon, authenticated;

create function ops.policy_acceptances_permanent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'policy acceptances cannot be changed' using errcode = 'P0001';
end;
$$;
revoke all on function ops.policy_acceptances_permanent() from public, anon, authenticated;
create trigger policy_acceptances_permanent
before update on ops.policy_acceptances
for each row execute function ops.policy_acceptances_permanent();

-- Every new membership while versions are required: record the account's
-- acceptance from its sign-up, then refuse unless it accepted every required
-- version. The launch founder is exempt.
create function ops.member_access_requires_policies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  if not exists (select 1 from ops.policy_requirements) then
    return new;
  end if;
  if new.user_id = (select m.founder_user_id from ops.member_launch_settings m where m.id) then
    return new;
  end if;
  select x.created_at, x.raw_user_meta_data into u from auth.users x where x.id = new.user_id;
  if ops.policies_accepted(coalesce(u.raw_user_meta_data, '{}'::jsonb)) then
    insert into ops.policy_acceptances (user_id, document, version, wording_version, accepted_at, source)
    select new.user_id, r.document, r.version, u.raw_user_meta_data -> 'policies_accepted' ->> 'wording', u.created_at, 'registration'
    from ops.policy_requirements r
    on conflict (user_id, document, version) do nothing;
  end if;
  if exists (select 1 from ops.policy_requirements r
             where not exists (select 1 from ops.policy_acceptances a
                               where a.user_id = new.user_id and a.document = r.document and a.version = r.version)) then
    raise exception 'policies_not_accepted' using errcode = 'P0001',
      detail = 'New members must accept the current Terms of Use, Member Privacy Notice, Community Standards and Rewards Rules.';
  end if;
  return new;
end;
$$;
revoke all on function ops.member_access_requires_policies() from public, anon, authenticated;
create trigger member_access_requires_policies
before insert on ops.member_access
for each row execute function ops.member_access_requires_policies();

-- ---------------------------------------------------------------------------
-- 3. The account creation hook: its 20261130000000 body, plus the
-- acceptance check after the adult confirmation.

create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(pg_catalog.btrim(coalesce(event -> 'user' ->> 'email', '')));
  v_meta jsonb := coalesce(event -> 'user' -> 'user_metadata', '{}'::jsonb);
  v_status text;
  refuse constant text := '{"error":{"http_code":403,"message":"%s"}}';
begin
  if v_email <> '' and ops.open_invitation_exists(v_email) then
    return '{}'::jsonb;
  end if;
  if coalesce(v_meta ->> 'adult_attested', '') <> 'true' then
    return pg_catalog.format(refuse, 'Registration needs confirmation that you are 18 or older.')::jsonb;
  end if;
  if not ops.policies_accepted(v_meta) then
    return pg_catalog.format(refuse, 'Registration needs your acceptance of the current Splitpost terms and policies.')::jsonb;
  end if;
  if v_email = '' or exists (
    select 1 from ops.blocked_email_domains d where v_email like '%@' || d.domain
  ) then
    return pg_catalog.format(refuse, 'Please use a permanent email address.')::jsonb;
  end if;
  v_status := (ops.registration_check(v_meta ->> 'registration_code')).status;
  if v_status = 'valid' then
    return '{}'::jsonb;
  end if;
  return pg_catalog.format(refuse, case v_status
    when 'paused' then 'Registration is paused right now. Please join the waitlist.'
    when 'closed' then 'The pilot is not open to new members yet. Please join the waitlist.'
    when 'full' then 'The pilot is full for now. Please join the waitlist.'
    when 'referrer_limit' then 'This invitation link has been used a lot today. Please try again tomorrow.'
    else 'This invitation or referral link is not valid.'
  end)::jsonb;
end;
$$;
revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
