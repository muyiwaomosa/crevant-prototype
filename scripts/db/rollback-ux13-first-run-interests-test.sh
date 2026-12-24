#!/usr/bin/env bash
# Tests the staging rollback of 20270131000000 (SP-UX-002 v1.3 correction: first-run interests reach My Interests),
# scripts/db/staging-rollback-ux13-first-run-interests.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-UX-002 v1.3 first-run interests'
SQL=scripts/db/staging-rollback-ux13-first-run-interests.sql
PHRASE='REMOVE STAGING UX13 FIRST RUN INTERESTS'
V=20270131000000
PRESENT="position('20270131000000' in pg_get_functiondef('public.app_set_profile_details(text, text, text, text[])'::regprocedure)) > 0"
NEXT_SQL=scripts/db/staging-rollback-sp007-clique-fast.sql
NEXT_LABEL='SP-PRODUCT-007 Clique strip performance'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "the function already restored" "create or replace function public.app_set_profile_details(p_identity text, p_bio text, p_follow_reason text, p_topics text[]) returns void language plpgsql security definer set search_path = '' as \$f\$ begin null; end \$f\$;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.member_topics),
                                  (select md5(coalesce(string_agg(member_id::text || node_id, ',' order by member_id, node_id), '')) from social.member_interest_nodes),
                                  (select count(*) from social.posts), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select position('20270131000000' in pg_get_functiondef('public.app_set_profile_details(text, text, text, text[])'::regprocedure)) = 0
                    and has_function_privilege('authenticated', 'public.app_set_profile_details(text, text, text, text[])', 'execute')
                    and not has_function_privilege('anon', 'public.app_set_profile_details(text, text, text, text[])', 'execute')"
want=$(sed -n '/^create or replace function public.app_set_profile_details/,/^\$\$;/p' supabase/migrations/20270116000000_loyalty_legacy_handover.sql | sed '1,/^as \$\$$/d;$d')
got=$(q "select prosrc from pg_proc where oid = 'public.app_set_profile_details(text, text, text, text[])'::regprocedure")
if [ -n "$want" ] && [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ] \
   && [ "$(q "select obj_description('public.app_set_profile_details(text, text, text, text[])'::regprocedure, 'pg_proc')")" = "$(grep -F "comment on function public.app_set_profile_details(text, text, text, text[]) is '" supabase/migrations/20270116000000_loyalty_legacy_handover.sql | tail -1 | sed "s/^comment on function [^ ]* [^ ]* [^ ]* [^ ]* is '//; s/';\$//; s/''/'/g")" ]; then
  ok "public.app_set_profile_details is exactly as 20270116000000 wrote it (source and comment)"
else
  bad "public.app_set_profile_details differs from 20270116000000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, interest (My Interests included), post, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
