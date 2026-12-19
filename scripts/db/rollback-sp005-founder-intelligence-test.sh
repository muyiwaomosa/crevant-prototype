#!/usr/bin/env bash
# Tests the staging rollback of 20270129600000 (SP-PRODUCT-005H founder intelligence),
# scripts/db/staging-rollback-sp005-founder-intelligence.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005H founder intelligence'
SQL=scripts/db/staging-rollback-sp005-founder-intelligence.sql
PHRASE='REMOVE STAGING SP005 FOUNDER INTELLIGENCE'
V=20270129600000
PRESENT="to_regprocedure('public.app_founder_intelligence(integer)') is not null and to_regprocedure('sim.loyalty_founder_intelligence(integer)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp005-reaction-permanence.sql
NEXT_LABEL='SP-PRODUCT-005C reaction permanence'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "founder_intelligence on" "update ops.feature_switches set enabled = true where feature = 'founder_intelligence';" "founder_intelligence is on"
refuses_with "another function using an object" "create function public.zz_uses_sp005_founder_intelligence() returns jsonb language sql as \$f\$ select sim.loyalty_founder_intelligence(28) \$f\$;" "another function uses an object of 20270129600000"
refuses_with "the report missing" "drop function public.app_founder_intelligence(integer);" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from sim.loyalty_awards),
                                  (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger), (select count(*) from sim.shadow_ledger),
                                  (select count(*) from sim.financial_holds),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.app_founder_intelligence(integer)') is null
                    and not exists (select 1 from pg_proc where proname like 'loyalty\_founder\_%')
                    and to_regprocedure('sim.loyalty_live_report(integer)') is not null and to_regprocedure('public.app_founder_shadow_report(integer)') is not null
                    and exists (select 1 from ops.feature_switches where feature = 'founder_intelligence')
                    and position('founder_intelligence' in pg_get_functiondef('public.app_features()'::regprocedure)) > 0"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, award, ledger row, shadow entry, hold and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
