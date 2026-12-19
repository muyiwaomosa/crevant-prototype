#!/usr/bin/env bash
# Tests the staging rollback of 20270130300000 (SP-PRODUCT-005 Staging review data registry),
# scripts/db/staging-rollback-sp005-review-accounts.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005 review accounts'
SQL=scripts/db/staging-rollback-sp005-review-accounts.sql
PHRASE='REMOVE STAGING SP005 REVIEW ACCOUNTS'
V=20270130300000
PRESENT="to_regclass('ops.review_accounts') is not null and to_regprocedure('ops.is_review_account(uuid)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp005-dashboard-components.sql
NEXT_LABEL='SP-PRODUCT-005H dashboard components'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using an object" "create function public.zz_uses_sp005_review_accounts() returns boolean language sql as \$f\$ select ops.is_review_account(null) \$f\$;" "another function uses an object of 20270130300000"
refuses_with "a review account still registered" "alter table ops.review_accounts disable trigger review_accounts_guard; insert into ops.review_accounts (user_id, label, created_by, reason) values (gen_random_uuid(), 'review-01', 'test', 'rollback test');" "the review registry still holds rows"
refuses_with "a review application still registered" "insert into ops.review_waitlist_entries (entry_id, label, created_by, reason) values (gen_random_uuid(), 'review-w01', 'test', 'rollback test');" "the review registry still holds rows"
refuses_with "the account helper missing" "drop function ops.is_review_account(uuid) cascade;" "expected objects are missing"
refuses_with "the class no longer reading the registry" "create or replace function analytics.class_for(p_user uuid) returns text language sql stable set search_path = '' as \$f\$ select 'actual' \$f\$;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from sim.loyalty_awards),
                                  (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger), (select count(*) from sim.settlement_entries),
                                  (select count(*) from ops.waitlist), (select count(*) from ops.invitations),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('ops.review_accounts') is null and to_regclass('ops.review_waitlist_entries') is null
                    and to_regprocedure('ops.is_review_account(uuid)') is null and to_regprocedure('ops.is_review_waitlist_entry(uuid)') is null
                    and to_regprocedure('ops.review_registry_guard()') is null
                    and to_regprocedure('analytics.class_for(uuid)') is not null and to_regprocedure('analytics.reporting_class(uuid,uuid)') is not null
                    and to_regprocedure('analytics.connection_pairs(timestamptz,timestamptz)') is not null
                    and to_regprocedure('ops.connections(timestamptz,timestamptz)') is not null
                    and to_regprocedure('sim.settlement_candidates(timestamptz,uuid)') is not null
                    and not has_function_privilege('authenticated', 'analytics.class_for(uuid)', 'execute')
                    and not has_function_privilege('authenticated', 'ops.connections(timestamptz,timestamptz)', 'execute')
                    and not has_function_privilege('service_role', 'analytics.reporting_class(uuid,uuid)', 'execute')
                    and not has_function_privilege('authenticated', 'sim.settlement_candidates(timestamptz,uuid)', 'execute')"
# Each restored function is exactly as its earlier migration wrote it.
same() { # <regprocedure> <migration file> <first line of its definition> <label>
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(awk -v pat="$3" 'index($0,pat)==1{p=1} p{print} p&&/^\$\$;/{exit}' "$2" | sed '1,/^as \$\$$/d;$d')
  if [ -n "$want" ] && [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then
    ok "$4 is exactly as $(basename "$2" | cut -d_ -f1) wrote it"
  else
    bad "$4 differs from $(basename "$2" | cut -d_ -f1)"
  fi
}
S=supabase/migrations/20270122000000_sample_economics_isolation.sql
same 'analytics.class_for(uuid)' $S "create or replace function analytics.class_for(p_user uuid)" analytics.class_for
same 'analytics.reporting_class(uuid,uuid)' $S "create function analytics.reporting_class(" analytics.reporting_class
same 'analytics.connection_pairs(timestamptz,timestamptz)' $S "create function analytics.connection_pairs(" analytics.connection_pairs
same 'ops.connections(timestamptz,timestamptz)' $S "create or replace function ops.connections(" ops.connections
same 'sim.settlement_candidates(timestamptz,uuid)' supabase/migrations/20270117000000_creator_post_labels.sql "create function sim.settlement_candidates(" sim.settlement_candidates
for f in reporting_class connection_pairs; do
  sig=$( [ $f = reporting_class ] && echo 'uuid, uuid' || echo 'timestamptz, timestamptz')
  want_comment=$(grep "^comment on function analytics.$f($sig) is '" $S | sed "s/^comment on function analytics.$f($sig) is '//; s/';\$//; s/''/'/g")
  if [ -n "$want_comment" ] && [ "$(q "select obj_description('analytics.$f($sig)'::regprocedure, 'pg_proc')")" = "$want_comment" ]; then
    ok "the comment of analytics.$f is exactly as 20270122000000 wrote it"
  else
    bad "the comment of analytics.$f differs from 20270122000000"
  fi
done
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, award, ledger row, settlement, waitlist entry, invitation and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
