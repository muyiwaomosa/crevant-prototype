-- SP-ACT-001 owner session, step 4a: create the 23 Splitpost-managed auth accounts in one block
-- (the official account and the 22 sample creators), in place of 23 dashboard "Add user" steps.
-- Before running: replace <mailbox> and <domain> on the two lines marked EDIT (the same values as 4b and 5).
--
-- Each account is created the way the dashboard's Add user with Auto Confirm makes it, written directly
-- (the pattern of scripts/db/staging-acceptance/accounts-lib.sql, used on hosted staging):
--   * auth.users: confirmed at creation, aud and role authenticated, app metadata provider email, NO password
--     (encrypted_password is empty, so no password can ever match), sign-in disabled at once (banned_until);
--   * auth.identities: provider email, identity_data with sub, email and email_verified true;
--   * the profile row comes from the existing trigger on confirmation (on_auth_user_confirmed), nothing else:
--     no membership, no registration, no age attestation, no policy acceptance.
-- All or nothing. It refuses with STOP: and creates nothing if the launch founder is not set, the mailbox or
-- domain is not filled in, or any of the 23 addresses already exists, unless that account was made by this
-- block earlier and is not yet provisioned (then it is kept as it is: running the block again is safe).
do $$
declare
  v_mailbox text := '<mailbox>';   -- EDIT: the mailbox name before the plus, for example ops
  v_domain  text := '<domain>';    -- EDIT: the Splitpost domain, for example splitpost.ca
  v_marker  constant text := 'sp-act-001-owner-session';
  v_parts   text[] := array['official', 'sample-art', 'sample-books', 'sample-career', 'sample-comedy', 'sample-community',
                            'sample-faith', 'sample-family', 'sample-film', 'sample-fitness', 'sample-food', 'sample-gaming',
                            'sample-growth', 'sample-learning', 'sample-money', 'sample-music', 'sample-relationships',
                            'sample-sports', 'sample-stories', 'sample-style', 'sample-tech', 'sample-travel', 'sample-wellness'];
  v_part text;
  v_email text;
  v_id uuid;
  v_cols text;
  v_vals text;
  v_blocked text[] := '{}';
  v_created integer := 0;
  v_kept integer := 0;
  c record;
begin
  if v_mailbox like '<%' or v_domain like '<%' or v_mailbox !~ '^[a-z0-9._-]+$' or v_domain !~ '^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$' then
    raise exception 'STOP: replace <mailbox> and <domain> on the two EDIT lines first (lowercase, no @)';
  end if;
  if not exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id is not null) then
    raise exception 'STOP: the launch founder is not set on this database';
  end if;
  -- Check all 23 first.
  foreach v_part in array v_parts loop
    v_email := v_mailbox || '+' || v_part || '@' || v_domain;
    v_id := null;
    select u.id into v_id from auth.users u where lower(u.email) = v_email;
    if v_id is not null and (
         coalesce((select to_jsonb(u) -> 'raw_app_meta_data' ->> 'splitpost_created_by' from auth.users u where u.id = v_id), '') <> v_marker
         or exists (select 1 from ops.managed_accounts m where m.user_id = v_id)
         or exists (select 1 from social.official_account o where o.user_id = v_id)) then
      v_blocked := v_blocked || v_email;
    end if;
  end loop;
  if cardinality(v_blocked) > 0 then
    raise exception 'STOP: % address(es) already exist and were not made by this block, or are already provisioned: %. Nothing was created',
      cardinality(v_blocked), array_to_string(v_blocked, ', ');
  end if;
  foreach v_part in array v_parts loop
    v_email := v_mailbox || '+' || v_part || '@' || v_domain;
    if exists (select 1 from auth.users u where lower(u.email) = v_email) then
      v_kept := v_kept + 1;
      continue;
    end if;
    v_id := gen_random_uuid();
    v_cols := 'id, email, email_confirmed_at, raw_user_meta_data, created_at';
    v_vals := format('%L, %L, now(), %L, now()', v_id, v_email, '{"email_verified": true}');
    -- Hosted Auth columns, where present (string columns Auth reads must not be null).
    for c in select x.col, x.val from (values
        ('instance_id', quote_literal('00000000-0000-0000-0000-000000000000')),
        ('aud', '''authenticated'''), ('role', '''authenticated'''),
        ('raw_app_meta_data', quote_literal(jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'),
                                                               'splitpost_created_by', v_marker)::text)),
        ('encrypted_password', ''''''),
        ('updated_at', 'now()'),
        ('confirmation_token', ''''''), ('recovery_token', ''''''), ('email_change_token_new', ''''''),
        ('email_change_token_current', ''''''), ('email_change', ''''''), ('phone_change', ''''''),
        ('phone_change_token', ''''''), ('reauthentication_token', ''''''),
        ('is_sso_user', 'false'), ('is_anonymous', 'false'),
        ('banned_until', quote_literal('2999-12-31 00:00:00+00'))) x(col, val)
      where exists (select 1 from information_schema.columns i
                    where i.table_schema = 'auth' and i.table_name = 'users' and i.column_name = x.col and i.is_generated = 'NEVER') loop
      v_cols := v_cols || ', ' || c.col;
      v_vals := v_vals || ', ' || c.val;
    end loop;
    execute format('insert into auth.users (%s) values (%s)', v_cols, v_vals);
    if to_regclass('auth.identities') is not null then
      v_cols := 'user_id, identity_data, provider';
      v_vals := format('%L, %L, %L', v_id,
                       jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false), 'email');
      for c in select x.col, x.val from (values
          ('provider_id', quote_literal(v_id::text)), ('created_at', 'now()'), ('updated_at', 'now()')) x(col, val)
        where exists (select 1 from information_schema.columns i
                      where i.table_schema = 'auth' and i.table_name = 'identities' and i.column_name = x.col and i.is_generated = 'NEVER') loop
        v_cols := v_cols || ', ' || c.col;
        v_vals := v_vals || ', ' || c.val;
      end loop;
      execute format('insert into auth.identities (%s) values (%s)', v_cols, v_vals);
    end if;
    v_created := v_created + 1;
  end loop;
  raise notice 'Created % account(s), kept % made earlier by this block', v_created, v_kept;
end $$;

-- Expected: 23 rows, each confirmed true, password_stored false, sign_in_disabled true, has_profile true,
-- has_email_identity true, member false.
select u.email,
       u.email_confirmed_at is not null as confirmed,
       coalesce(u.encrypted_password, '') <> '' as password_stored,
       u.banned_until > now() as sign_in_disabled,
       exists (select 1 from public.profiles p where p.id = u.id) as has_profile,
       (select count(*) = 1 from auth.identities i where i.user_id = u.id and i.provider = 'email') as has_email_identity,
       exists (select 1 from ops.member_access a where a.user_id = u.id) as member
from auth.users u
where u.raw_app_meta_data ->> 'splitpost_created_by' = 'sp-act-001-owner-session'
order by u.email;
