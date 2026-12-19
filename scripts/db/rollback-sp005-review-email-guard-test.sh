#!/usr/bin/env bash
# Tests the staging rollback of 20270130400000 (SP-PRODUCT-005 Staging review data email guard),
# scripts/db/staging-rollback-sp005-review-email-guard.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005 review email guard'
SQL=scripts/db/staging-rollback-sp005-review-email-guard.sql
PHRASE='REMOVE STAGING SP005 REVIEW EMAIL GUARD'
V=20270130400000
PRESENT="to_regprocedure('ops.review_entry_email_guard()') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp005-review-accounts.sql
NEXT_LABEL='SP-PRODUCT-005 review accounts'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the guard" "create function public.zz_uses_sp005_review_email_guard() returns text language sql as \$f\$ select 'review_entry_email_guard' \$f\$;" "another function uses an object of 20270130400000"
refuses_with "another function using the retry helper" "create function public.zz_uses_sp005_review_invitation() returns boolean language sql as \$f\$ select ops.is_review_invitation(null) \$f\$;" "another function uses an object of 20270130400000"
refuses_with "a review application still registered" "insert into ops.review_waitlist_entries (entry_id, label, created_by, reason) values (gen_random_uuid(), 'review-w01', 'test', 'rollback test');" "a review application is still registered"
refuses_with "the invitation guard missing" "drop trigger review_entry_invitation_guard on ops.invitations;" "expected objects are missing"
refuses_with "the create no longer skipping review applications" "create or replace function public.svc_invitation_create(p_waitlist_id uuid) returns jsonb language sql volatile security definer set search_path = '' as \$f\$ select ops.bridge_invitation_create(p_waitlist_id) \$f\$;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from ops.waitlist_review), (select count(*) from ops.waitlist_waves), (select count(*) from ops.waitlist_wave_members),
                                  (select count(*) from ops.invitations), (select count(*) from ops.review_accounts),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('ops.review_entry_email_guard()') is null
                    and to_regprocedure('ops.is_review_invitation(uuid)') is null
                    and not exists (select 1 from pg_trigger where tgname in ('review_entry_wave_guard', 'review_entry_invitation_guard'))
                    and to_regprocedure('ops.is_review_waitlist_entry(uuid)') is not null
                    and has_function_privilege('service_role', 'public.svc_invitation_create(uuid)', 'execute')
                    and not has_function_privilege('authenticated', 'public.svc_invitation_create(uuid)', 'execute')
                    and has_function_privilege('service_role', 'public.svc_waitlist_bridge_pending()', 'execute')
                    and not has_function_privilege('anon', 'public.svc_invitation_retry_list()', 'execute')
                    and obj_description('public.svc_invitation_create(uuid)'::regprocedure, 'pg_proc') is null"
# Each restored function is exactly as its earlier migration wrote it.
same() { # <regprocedure> <migration file> <first line of its definition> <label>
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(awk -v pat="$3" 'index($0,pat)==1{p=1} p{print} p&&/\$\$;/{exit}' "$2" | sed -n '/as \$\$/,$p' | sed '1s/.*as \$\$//; $s/\$\$;.*//')
  if [ -n "$(printf '%s' "$want" | tr -d '[:space:]')" ] && [ "$(printf '%s' "$got" | sed '/^\s*$/d')" = "$(printf '%s' "$want" | sed '/^\s*$/d')" ]; then
    ok "$4 is exactly as $(basename "$2" | cut -d_ -f1) wrote it"
  else
    bad "$4 differs from $(basename "$2" | cut -d_ -f1)"
  fi
}
same 'public.svc_waitlist_bridge_pending()' supabase/migrations/20270129700000_sp005_waitlist_waves.sql "create or replace function public.svc_waitlist_bridge_pending()" svc_waitlist_bridge_pending
same 'public.svc_invitation_create(uuid)' supabase/migrations/20261224000000_waitlist_invitations.sql "create function public.svc_invitation_create(" svc_invitation_create
same 'public.svc_invitation_retry_list()' supabase/migrations/20261224000000_waitlist_invitations.sql "create function public.svc_invitation_retry_list()" svc_invitation_retry_list
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every waitlist entry, wave, invitation, registry row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
