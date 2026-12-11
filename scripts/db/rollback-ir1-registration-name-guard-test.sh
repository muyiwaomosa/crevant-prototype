#!/usr/bin/env bash
# Tests the staging rollback of 20270126700000 (IR-1 registration name guard),
# scripts/db/staging-rollback-ir1-registration-name-guard.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='IR-1 registration name guard'
SQL=scripts/db/staging-rollback-ir1-registration-name-guard.sql
PHRASE='REMOVE STAGING IR-1 NAME GUARD'
V=20270126700000
PRESENT="to_regprocedure('ops.name_looks_like_password(text)') is not null"
NEXT_SQL=scripts/db/staging-rollback-ux13-home-recommendations.sql
NEXT_LABEL='the SP-UX-002 v1.3 Home recommendations'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_ir1() returns boolean language sql as \$f\$ select ops.name_looks_like_password('x') \$f\$;" "another function uses an object of 20270126700000"
ACCOUNTS_BEFORE=$(q "select concat_ws('|', (select count(*) from auth.users), (select count(*) from ops.registrations), (select count(*) from ops.member_access),
                                        (select count(*) || ':' || coalesce(md5(string_agg(id::text || coalesce(username, '') || coalesce(display_name, ''), ',' order by id)), '') from public.profiles))")
check_then_apply "select to_regprocedure('ops.name_looks_like_password(text)') is null
                    and pg_get_functiondef('public.hook_before_user_created(jsonb)'::regprocedure) !~ 'name_looks_like_password'
                    and pg_get_functiondef('public.hook_before_user_created(jsonb)'::regprocedure) ~ 'policies_accepted'
                    and pg_get_functiondef('public.app_set_profile(text, text)'::regprocedure) !~ 'name_looks_like_password'
                    and pg_get_functiondef('public.app_set_profile(text, text)'::regprocedure) ~ 'current_access'
                    and has_function_privilege('supabase_auth_admin', 'public.hook_before_user_created(jsonb)', 'execute')
                    and not has_function_privilege('anon', 'public.app_set_profile(text, text)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_set_profile(text, text)', 'execute')"
after=$(kept)
if [ "$after" = "$KEPT_BEFORE" ] \
   && [ "$(q "select concat_ws('|', (select count(*) from auth.users), (select count(*) from ops.registrations), (select count(*) from ops.member_access),
                                  (select count(*) || ':' || coalesce(md5(string_agg(id::text || coalesce(username, '') || coalesce(display_name, ''), ',' order by id)), '') from public.profiles))")" = "$ACCOUNTS_BEFORE" ]; then
  ok "every account, registration, member, profile, post and switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
