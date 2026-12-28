#!/usr/bin/env bash
# Tests the staging rollback of 20270128700000 (SP-PRODUCT-004: the 25-creator My Clique limit),
# scripts/db/staging-rollback-sp004-clique-limit.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-004 My Clique limit'
SQL=scripts/db/staging-rollback-sp004-clique-limit.sql
PHRASE='REMOVE STAGING SP004 CLIQUE LIMIT'
V=20270128700000
PRESENT="to_regprocedure('public.app_clique_limit()') is not null and to_regprocedure('social.clique_limit()') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp004-video-autoplay.sql
NEXT_LABEL='SP-PRODUCT-004 video autoplay switch'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the limit" "create function public.zz_uses_sp004_clique_limit() returns integer language sql as \$f\$ select social.clique_limit() \$f\$;" "another function uses an object of 20270128700000"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.follows),
                                  (select count(*) from social.clique_members), (select count(*) from social.clique_members where removed_at is null),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.app_clique_limit()') is null
                    and to_regprocedure('social.clique_limit()') is null
                    and pg_get_functiondef('social.clique_members_guard()'::regprocedure) !~ 'clique_limit'
                    and pg_get_functiondef('social.clique_members_guard()'::regprocedure) ~ 'not_following'
                    and exists (select 1 from pg_trigger where tgrelid = 'social.clique_members'::regclass and not tgisinternal
                                and tgfoid = 'social.clique_members_guard()'::regprocedure)"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'social.clique_members_guard()' 'social.clique_members_guard()' supabase/migrations/20261201000000_relationships.sql clique_members_guard
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, follow, Clique membership, ledger and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
