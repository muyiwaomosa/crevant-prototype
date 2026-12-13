#!/usr/bin/env bash
# Tests the staging rollback of 20270127600000 (SP-PRODUCT-003 release dependency: Package A's earning rules read
# without PTS-2), scripts/db/staging-rollback-pkga-earning-rules-compat.sql, against a LOCAL Supabase database. Called
# by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Earning rules compatibility'
SQL=scripts/db/staging-rollback-pkga-earning-rules-compat.sql
PHRASE='REMOVE STAGING EARNING RULES COMPAT'
V=20270127600000
PRESENT="position('v_max_rate' in pg_get_functiondef('public.app_earning_rules()'::regprocedure)) > 0"
NEXT_SQL=scripts/db/staging-rollback-pkge-bell-count.sql
NEXT_LABEL='the Package E bell correction'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "PTS-2 missing" "alter function sim.video_attention_policy() rename to zz_hidden_policy;" "PTS-2 (sim.video_attention_policy) is not applied here"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts),
                                  (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_awards),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select position('v_max_rate' in pg_get_functiondef('public.app_earning_rules()'::regprocedure)) = 0
                    and has_function_privilege('authenticated', 'public.app_earning_rules()', 'execute')
                    and not has_function_privilege('anon', 'public.app_earning_rules()', 'execute')
                    and obj_description('public.app_earning_rules()'::regprocedure, 'pg_proc') like 'Package A (20270126900000): the earning rules in force%'"
RESTORED=$(q "select prosrc from pg_proc where oid = 'public.app_earning_rules()'::regprocedure")
WANT=$(sed -n '/^create function public.app_earning_rules()/,/^\$\$;/p' supabase/migrations/20270126900000_pkga_my_split_interest.sql | sed '1,/^as \$\$$/d;$d')
if [ "$(printf '%s' "$RESTORED" | sed '/^$/d')" = "$(printf '%s' "$WANT" | sed '/^$/d')" ]; then
  ok "app_earning_rules is exactly as 20270126900000 wrote it"
else
  bad "app_earning_rules differs from 20270126900000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, ledger, award and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
