-- Staging-safe, read-only: IR-1 registration name guard (20270126700000). Checks:
--   * ops.name_looks_like_password is server only (no client role can call it) with an empty search path, and gives
--     the answer of src/auth/credentialSafety.ts looksLikePassword for every shared case below
--     (src/auth/credentialSafety.test.ts reads these same cases from this file);
--   * the account creation hook refuses a sign-up whose display_name looks like a password, before any other check,
--     and does not refuse an ordinary name for that reason (calling the hook stores nothing);
--   * app_set_profile still needs pilot membership, is not callable by anon, and refuses a new password-like name.
-- Catalog reads and pure function calls only. Skipped until 20270126700000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('ops.name_looks_like_password(text)') is not null as applied \gset
\if :applied

do $$
declare
  bad text[] := '{}';
  c record;
  r text;
  refusal jsonb;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'ops.name_looks_like_password(text)', 'execute') then
      bad := bad || format('ops.name_looks_like_password is callable by %s', r);
    end if;
  end loop;
  if not exists (select 1 from pg_proc p where p.oid = 'ops.name_looks_like_password(text)'::regprocedure
                 and p.proconfig @> array['search_path=""']) then
    bad := bad || 'ops.name_looks_like_password has no empty search path'::text;
  end if;

  for c in select * from (values
      ($n$Synth3tic!Pass-IR1$n$, true),
      ($n$abcdef-ghijk1-lmnopq$n$, true),
      ($n$aB3dE5fG7hJ9kL$n$, true),
      ($n$Summer2024!$n$, true),
      ($n$Password!$n$, false),
      ($n$john@doe.com$n$, false),
      ($n$Xy7$Qp2#$n$, true),
      ($n$correct_horse_battery$n$, false),
      ($n$１２３４５６７８ａ$n$, true),
      ($n$a|b|c|d|e$n$, false),
      ($n$[brackets]x$n$, false),
      ($n$Ada Lovelace$n$, false),
      ($n$O'Connor$n$, false),
      ($n$Jean-Luc Picard$n$, false),
      ($n$Anne-Marie$n$, false),
      ($n$Zoë Saldaña$n$, false),
      ($n$李小龙$n$, false),
      ($n$Nguyễn Văn An$n$, false),
      ($n$محمد عبدالله$n$, false),
      ($n$Ольга Петрова$n$, false),
      ($n$McDonald$n$, false),
      ($n$DeShawn$n$, false),
      ($n$Kate88$n$, false),
      ($n$Muyiwa$n$, false),
      ($n$Mary_Jane$n$, false),
      ($n$Anne&Robert$n$, false),
      ($n$12345678$n$, true),
      ($n$St. John-Smith$n$, false),
      ($n$Mary Jane 2$n$, false),
      ('', false),
      ($n$Ana (she/her)$n$, false),
      ($n$Bartholomew$n$, false),
      ($n$José María$n$, false),
      ($n$ŁukaszŻółć$n$, false)
    ) v(name, password_like) loop
    if ops.name_looks_like_password(c.name) is distinct from c.password_like then
      bad := bad || format('ops.name_looks_like_password(%L) should be %s', c.name, c.password_like);
    end if;
  end loop;

  refusal := public.hook_before_user_created(jsonb_build_object('user', jsonb_build_object(
    'email', 'ir1-check@example.invalid', 'user_metadata', jsonb_build_object('display_name', 'Synth3tic!Pass-IR1'))));
  if coalesce(refusal -> 'error' ->> 'message', '') not like 'That looks like a password, not a name.%' then
    bad := bad || format('the hook did not refuse a password-like name: %s', refusal);
  end if;
  refusal := public.hook_before_user_created(jsonb_build_object('user', jsonb_build_object(
    'email', 'ir1-check@example.invalid', 'user_metadata', jsonb_build_object('display_name', 'Ada Lovelace'))));
  if coalesce(refusal -> 'error' ->> 'message', '') like '%looks like a password%' then
    bad := bad || 'the hook refused an ordinary name as a password'::text;
  end if;

  if has_function_privilege('anon', 'public.app_set_profile(text, text)', 'execute') then
    bad := bad || 'app_set_profile is callable by anon'::text;
  end if;
  if pg_get_functiondef('public.app_set_profile(text, text)'::regprocedure) !~ 'name_looks_like_password'
     or pg_get_functiondef('public.app_set_profile(text, text)'::regprocedure) !~ 'social.current_access' then
    bad := bad || 'app_set_profile does not check membership and the name'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: IR-1 registration name guard: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: IR-1 registration name guard (% shared cases)', (select count(*) from (values ($n$Synth3tic!Pass-IR1$n$, true),
      ($n$abcdef-ghijk1-lmnopq$n$, true),
      ($n$aB3dE5fG7hJ9kL$n$, true),
      ($n$Summer2024!$n$, true),
      ($n$Password!$n$, false),
      ($n$john@doe.com$n$, false),
      ($n$Xy7$Qp2#$n$, true),
      ($n$correct_horse_battery$n$, false),
      ($n$１２３４５６７８ａ$n$, true),
      ($n$a|b|c|d|e$n$, false),
      ($n$[brackets]x$n$, false),
      ($n$Ada Lovelace$n$, false),
      ($n$O'Connor$n$, false),
      ($n$Jean-Luc Picard$n$, false),
      ($n$Anne-Marie$n$, false),
      ($n$Zoë Saldaña$n$, false),
      ($n$李小龙$n$, false),
      ($n$Nguyễn Văn An$n$, false),
      ($n$محمد عبدالله$n$, false),
      ($n$Ольга Петрова$n$, false),
      ($n$McDonald$n$, false),
      ($n$DeShawn$n$, false),
      ($n$Kate88$n$, false),
      ($n$Muyiwa$n$, false),
      ($n$Mary_Jane$n$, false),
      ($n$Anne&Robert$n$, false),
      ($n$12345678$n$, true),
      ($n$St. John-Smith$n$, false),
      ($n$Mary Jane 2$n$, false),
      ('', false),
      ($n$Ana (she/her)$n$, false),
      ($n$Bartholomew$n$, false),
      ($n$José María$n$, false),
      ($n$ŁukaszŻółć$n$, false)) v(a, b));
end $$;

\else
\echo 'Skipped 101_ir1_registration_name_guard.sql: 20270126700000 is not applied here'
\endif
