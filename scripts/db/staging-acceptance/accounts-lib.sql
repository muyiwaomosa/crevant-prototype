-- STAGING ONLY. Shared helpers for staging acceptance test accounts, included (\ir) by
--   scripts/db/staging-acceptance/sp-act-001.sql    inside its one transaction, always rolled back;
--   scripts/db/staging-acceptance-accounts.sql      the hosted browser accounts (seed, committed; remove).
-- Defines temporary functions only (this session); no transaction control and nothing else.
--
-- The accounts are test data, modelled on the staging review fixture (scripts/db/staging-review-fixture.sql):
-- addresses on the reserved .invalid domain (@staging-acceptance.invalid, never deliverable), marked
-- {"staging_acceptance": true} in their auth metadata, members only of the 'tester' cohort (the cohort the North Star,
-- activation and the scorecards already exclude), granted by 'staging-acceptance'. Accounts that are not meant to
-- sign in are banned in Auth. A member account is created as a registration creates one: the member documents
-- currently required (if any) accepted in its sign-up metadata, then the 18+ confirmation and its profile through the
-- member's own functions.
--
-- The member launch gate stays exactly as it is. While external member access is closed (as on staging), the gate
-- gives membership to nobody but the launch founder. pg_temp.sa_gate is the only code here that touches the gate:
-- inside the caller's transaction it opens it through its own recorded switch (owner only) and closes it again, so no
-- other session ever sees it open (other sessions read committed data only). pg_temp.sa_grant uses it to grant the
-- tester cohort to one designated acceptance account at a time; sp-act-001.sql uses it around the sample economics
-- rehearsal, whose synthetic fans are tester members too (and are rolled back by the rehearsal itself). Every caller
-- checks before its end that the gate is exactly as it began, as the review fixture does (scripts/db/test-guards.sh
-- pins this file and its callers to that pattern).

-- A statement as a member (their JWT, the authenticated role), or as a visitor (null: the anon role); its answer as
-- jsonb (null for a void function). Errors stop the caller.
create function pg_temp.sa_get(p_member uuid, p_sql text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  if p_member is null then
    perform pg_catalog.set_config('request.jwt.claims', '', true);
    set local role anon;
  else
    perform pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', p_member, 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
  execute 'select to_jsonb(x) from (' || p_sql || ') s(x)' into v;
  reset role;
  perform pg_catalog.set_config('request.jwt.claims', '', true);
  return v;
exception when others then
  reset role;
  perform pg_catalog.set_config('request.jwt.claims', '', true);
  raise;
end $$;

-- The same, but an error comes back as {"error": "..."} (its effects undone) instead of stopping the caller.
create function pg_temp.sa_try(p_member uuid, p_sql text) returns jsonb language plpgsql as $$
begin
  return coalesce(pg_temp.sa_get(p_member, p_sql), 'null'::jsonb);
exception when others then
  return pg_catalog.jsonb_build_object('error', sqlerrm);
end $$;

-- The launch gate's own recorded switch, inside the caller's transaction only: sa_gate(true) opens external member
-- access if it is closed (owner only) and remembers that it did; sa_gate(false) closes it again only if sa_gate(true)
-- opened it. The settings row stays locked until the transaction ends, so no other change to the gate can interleave,
-- and no other session ever sees it open. The only caller outside this file is sp-act-001.sql, around the sample
-- economics rehearsal (whose synthetic fans are tester members). Not nestable.
create function pg_temp.sa_gate(p_open boolean) returns void language plpgsql as $$
declare
  v_open boolean;
  v_state text := coalesce(pg_catalog.current_setting('sa.gate', true), '');
begin
  select s.external_access_approved into v_open from ops.member_launch_settings s where s.id for update;
  if p_open then
    if v_state <> '' then
      raise exception 'the launch gate helper is already in use in this transaction';
    end if;
    perform pg_catalog.set_config('sa.gate', case when v_open then 'was open' else 'opened' end, true);
    if not v_open then
      perform ops.set_external_access('staging-acceptance', true, 'APPROVE EXTERNAL MEMBER ACCESS');
    end if;
  else
    if v_state = '' then
      raise exception 'the launch gate helper was not opened in this transaction';
    end if;
    if v_state = 'opened' then
      perform ops.set_external_access('staging-acceptance', false);
    end if;
    perform pg_catalog.set_config('sa.gate', '', true);
  end if;
end $$;

-- The one way an acceptance account becomes a member: tester cohort, to a designated acceptance account only, inside
-- the launch gate's own recorded switch, closed again before anything else happens (see the header).
create function pg_temp.sa_grant(p_id uuid) returns void language plpgsql as $$
declare
  v_open boolean;
begin
  if not exists (select 1 from auth.users u
                 where u.id = p_id
                   and u.raw_user_meta_data ->> 'staging_acceptance' = 'true'
                   and u.email ~ '^[a-z0-9-]+@staging-acceptance\.invalid$')
     or exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id = p_id)
     or exists (select 1 from ops.managed_accounts m where m.user_id = p_id) then
    raise exception 'refused: membership may be given only to a designated staging acceptance account';
  end if;
  -- The caller may already hold the gate open (pg_temp.sa_gate) for several accounts: then just grant.
  if coalesce(pg_catalog.current_setting('sa.gate', true), '') <> '' then
    perform ops.grant_member_access(p_id, 'tester', 'staging-acceptance', null, 'Staging acceptance: test data');
    return;
  end if;
  select s.external_access_approved into v_open from ops.member_launch_settings s where s.id;
  perform pg_temp.sa_gate(true);
  perform ops.grant_member_access(p_id, 'tester', 'staging-acceptance', null, 'Staging acceptance: test data');
  perform pg_temp.sa_gate(false);
  if (select s.external_access_approved from ops.member_launch_settings s where s.id) is distinct from v_open then
    raise exception 'the launch gate did not return to its state; nothing was changed';
  end if;
end $$;

-- An acceptance account. p_password_hash: a bcrypt hash for an account that signs in with a password (null: no
-- password); p_sign_in false: banned in Auth; p_confirmed false: the email is not confirmed (no profile, no
-- membership); p_member: a tester member, adult confirmed, with p_username and p_display as its profile when
-- p_username is given (left unset otherwise, so first run asks for it).
create function pg_temp.sa_account(p_id uuid, p_email text, p_display text, p_username text, p_sign_in boolean,
                                   p_confirmed boolean, p_member boolean, p_password_hash text) returns uuid
language plpgsql as $$
declare
  v_cols text := 'id, email, email_confirmed_at, raw_user_meta_data, created_at';
  v_vals text;
  c record;
begin
  if p_email !~ '^[a-z0-9-]+@staging-acceptance\.invalid$' then
    raise exception 'refused: an acceptance account''s address must be on @staging-acceptance.invalid';
  end if;
  if exists (select 1 from auth.users u where u.id = p_id or lower(u.email) = p_email) then
    raise exception 'refused: an account with that id or address already exists';
  end if;
  v_vals := pg_catalog.format('%L, %L, %s, %L, now()', p_id, p_email, case when p_confirmed then 'now()' else 'null' end,
    pg_catalog.jsonb_build_object('staging_acceptance', true, 'display_name', p_display)
    || case when p_member then coalesce((select pg_catalog.jsonb_build_object('policies_accepted',
                     pg_catalog.jsonb_object_agg(r.document, r.version) || '{"wording": "staging-acceptance"}'::jsonb)
                   from ops.policy_requirements r having count(*) > 0), '{}'::jsonb) else '{}'::jsonb end);
  -- Hosted Auth columns, where present: string columns Auth reads must not be null.
  for c in select x.col, x.val from (values
      ('instance_id', pg_catalog.quote_literal('00000000-0000-0000-0000-000000000000')),
      ('aud', '''authenticated'''), ('role', '''authenticated'''),
      ('raw_app_meta_data', pg_catalog.quote_literal('{"provider": "email", "providers": ["email"], "staging_acceptance": true}')),
      ('encrypted_password', coalesce(pg_catalog.quote_literal(p_password_hash), '''''')),
      ('updated_at', 'now()'),
      ('confirmation_token', ''''''), ('recovery_token', ''''''), ('email_change_token_new', ''''''),
      ('email_change_token_current', ''''''), ('email_change', ''''''), ('phone_change', ''''''),
      ('phone_change_token', ''''''), ('reauthentication_token', ''''''),
      ('banned_until', case when p_sign_in then 'null' else 'now() + interval ''100 years''' end)) x(col, val)
    where exists (select 1 from information_schema.columns i
                  where i.table_schema = 'auth' and i.table_name = 'users' and i.column_name = x.col and i.is_generated = 'NEVER') loop
    v_cols := v_cols || ', ' || c.col;
    v_vals := v_vals || ', ' || c.val;
  end loop;
  execute pg_catalog.format('insert into auth.users (%s) values (%s)', v_cols, v_vals);
  -- Signing in with a password needs the email identity.
  if p_sign_in and pg_catalog.to_regclass('auth.identities') is not null then
    v_cols := 'user_id, identity_data, provider';
    v_vals := pg_catalog.format('%L, %L, %L', p_id,
                pg_catalog.jsonb_build_object('sub', p_id::text, 'email', p_email, 'email_verified', p_confirmed), 'email');
    for c in select x.col, x.val from (values
        ('provider_id', pg_catalog.quote_literal(p_id::text)), ('created_at', 'now()'), ('updated_at', 'now()')) x(col, val)
      where exists (select 1 from information_schema.columns i
                    where i.table_schema = 'auth' and i.table_name = 'identities' and i.column_name = x.col and i.is_generated = 'NEVER') loop
      v_cols := v_cols || ', ' || c.col;
      v_vals := v_vals || ', ' || c.val;
    end loop;
    execute pg_catalog.format('insert into auth.identities (%s) values (%s)', v_cols, v_vals);
  end if;
  if p_member then
    perform pg_temp.sa_grant(p_id);
    perform pg_temp.sa_get(p_id, $q$select public.app_attest_adult('adult-v1')$q$);
    if p_username is not null then
      perform pg_temp.sa_get(p_id, pg_catalog.format('select public.app_set_profile(%L, %L)', p_username, p_display));
    end if;
  end if;
  return p_id;
end $$;

-- A post by an acceptance member, published through the member's own app_create_post. SP-PRODUCT-007 (visual first):
-- while visual_first is on, that refuses a post without a photo or video (media_required), and an acceptance account
-- has no real picture to upload, so the same post is then stored as the member's photo post: an upload record and its
-- link written here (owner only, test data like the account, removed with it), with no file in Storage (the app shows
-- its usual missing-picture state). Any other refusal stops the caller. Returns the post's id.
create function pg_temp.sa_post(p_member uuid, p_body text) returns uuid language plpgsql as $$
declare
  r jsonb;
  v_upload uuid := gen_random_uuid();
  v_id uuid;
begin
  r := pg_temp.sa_try(p_member, pg_catalog.format('select public.app_create_post(%L, gen_random_uuid())', p_body));
  if pg_catalog.jsonb_typeof(r) = 'string' then
    return (r #>> '{}')::uuid;
  end if;
  if r ->> 'error' is distinct from 'media_required' or not ops.feature_on('visual_first') then
    raise exception 'the acceptance post was not published: %', coalesce(r ->> 'error', r::text);
  end if;
  insert into social.media_uploads (id, user_id, kind, full_path, feed_path, status, width, height, full_bytes, feed_bytes, stored_at, finished_at)
  values (v_upload, p_member, 'photo', p_member::text || '/' || v_upload::text || '.jpg', p_member::text || '/' || v_upload::text || '-feed.jpg',
          'published', 1200, 1200, 1000, 500, pg_catalog.now(), pg_catalog.now());
  insert into social.posts (author_id, body, client_request_id, media_kind) values (p_member, p_body, gen_random_uuid(), 'photo')
  returning id into v_id;
  insert into social.post_media (post_id, upload_id, kind) values (v_id, v_upload, 'photo');
  return v_id;
end $$;

-- An acceptance account's id, fixed within one run (p_salt) and new for each run: closed ledger rows are kept after
-- an account deletion on purpose, so ids are never reused.
create function pg_temp.sa_id(p_salt text, p_what text) returns uuid language sql immutable as $$
  select pg_catalog.md5('staging-acceptance:' || p_salt || ':' || p_what)::uuid $$;
