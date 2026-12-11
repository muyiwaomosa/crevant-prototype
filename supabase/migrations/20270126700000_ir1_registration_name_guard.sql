-- IR-1 (Dec 11, 2026): a registration or profile name must never carry a password.
--
-- A pilot member saw his registration password as his suggested username: the register page's "Your name" value,
-- stored by Supabase Auth as user metadata (display_name), held the password, and the first profile step derived a
-- username from it. The register page now checks the name against the password when the form is sent (the server
-- can't: it never sees the password next to the name). This migration adds the server half, so a direct API call
-- gets the same answer as the form:
--   1. ops.name_looks_like_password(text): the rule of src/auth/credentialSafety.ts looksLikePassword, exactly
--      (8 or more characters after NFKC and trimming, no whitespace, and a digit or a password symbol). Names with spaces, apostrophes, hyphens, accents or any script pass.
--   2. public.hook_before_user_created: its 20261229000000 body, with one refusal first: a display_name in the
--      sign-up metadata that looks like a password. Nothing is stored for a refused sign-up.
--   3. public.app_set_profile: its 20261122000000 body, refusing a NEW display name that looks like a password
--      (display_name_password_like). An unchanged name is left alone, so no existing member is locked out of
--      saving their profile, and nothing existing is changed or read beyond the member's own row.
-- No data is changed. Existing accounts are handled by the founder's reviewed IR-1 procedure, not here.
-- Independent of every held migration (supabase/members-independent-migrations.txt): no held migration defines
-- or replaces these functions.

-- ---------------------------------------------------------------------------
-- 1. The rule.

create or replace function ops.name_looks_like_password(p_name text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when pg_catalog.char_length(x.s) < 8 or x.s ~ '[[:space:]]' then false
    else x.s ~ '[0-9]' or x.s ~ '[][!@#$%^&*_=+?/\\|<>~`;:"{}()]'
  end
  from (select pg_catalog.btrim(normalize(coalesce(p_name, ''), NFKC), E' \t\n\r\f\v') as s) x
$$;
revoke all on function ops.name_looks_like_password(text) from public, anon, authenticated;
comment on function ops.name_looks_like_password(text) is
  'IR-1: true for a name that looks like a password (the rule of src/auth/credentialSafety.ts looksLikePassword). Server only.';

-- ---------------------------------------------------------------------------
-- 2. The account creation hook: its 20261229000000 body, plus the name check first.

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
  -- IR-1: before anything else, invitations included: a password must never be stored as a name.
  if ops.name_looks_like_password(v_meta ->> 'display_name') then
    return pg_catalog.format(refuse, 'That looks like a password, not a name. Please enter your name as you would like people to see it.')::jsonb;
  end if;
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

-- ---------------------------------------------------------------------------
-- 3. Choosing a username and display name: its 20261122000000 body, plus the name check.

create or replace function public.app_set_profile(p_username text, p_display_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_access();
begin
  if ops.name_looks_like_password(p_display_name)
     and p_display_name is distinct from (select p.display_name from public.profiles p where p.id = v_uid) then
    raise exception 'display_name_password_like' using errcode = 'P0001';
  end if;
  update public.profiles set username = p_username, display_name = p_display_name where id = v_uid;
end;
$$;
comment on function public.app_set_profile(text, text) is 'Sets the member''s own username and display name (the existing profile rules apply; IR-1: a new display name that looks like a password is refused). Needs active pilot membership.';
revoke all on function public.app_set_profile(text, text) from public, anon;
grant execute on function public.app_set_profile(text, text) to authenticated, service_role;
