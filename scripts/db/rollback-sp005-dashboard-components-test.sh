#!/usr/bin/env bash
# Tests the staging rollback of 20270130200000 (SP-PRODUCT-005H founder dashboard, revised components),
# scripts/db/staging-rollback-sp005-dashboard-components.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005H dashboard components'
SQL=scripts/db/staging-rollback-sp005-dashboard-components.sql
PHRASE='REMOVE STAGING SP005 DASHBOARD COMPONENTS'
V=20270130200000
PRESENT="to_regprocedure('sim.loyalty_founder_side(text)') is not null and to_regprocedure('sim.loyalty_founder_intelligence(integer)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp005-leaderboard-categories.sql
NEXT_LABEL='SP-PRODUCT-005D leaderboard categories'
. scripts/db/rollback-ext-lib.sh
APP_BEFORE=$(q "select md5(prosrc) || '|' || coalesce(obj_description(oid, 'pg_proc'), '') || '|' || array_to_string(proacl, ',') from pg_proc where oid = 'public.app_founder_intelligence(integer)'::regprocedure")
common_refusals
refuses_with "another function using an object" "create function public.zz_uses_sp005_dashboard_components() returns text language sql as \$f\$ select sim.loyalty_founder_side('view') \$f\$;" "another function uses an object of 20270130200000"
refuses_with "the helper missing" "create or replace function sim.loyalty_founder_intelligence(p_days integer) returns jsonb language sql as \$f\$ select null::jsonb \$f\$; drop function sim.loyalty_founder_side(text);" "expected objects are missing"
refuses_with "the report not reading the helper" "create or replace function sim.loyalty_founder_intelligence(p_days integer) returns jsonb language sql as \$f\$ select null::jsonb \$f\$;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from sim.loyalty_awards),
                                  (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger), (select count(*) from sim.shadow_ledger),
                                  (select count(*) from sim.financial_holds),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('sim.loyalty_founder_side(text)') is null
                    and to_regprocedure('sim.loyalty_founder_intelligence(integer)') is not null
                    and to_regprocedure('sim.loyalty_founder_entries()') is not null and to_regprocedure('sim.loyalty_founder_groups()') is not null
                    and to_regprocedure('sim.loyalty_founder_concentration(numeric[])') is not null
                    and to_regprocedure('sim.loyalty_cp_source_category(text)') is not null
                    and not has_function_privilege('authenticated', 'sim.loyalty_founder_intelligence(integer)', 'execute')
                    and not has_function_privilege('service_role', 'sim.loyalty_founder_intelligence(integer)', 'execute')
                    and not has_function_privilege('anon', 'sim.loyalty_founder_intelligence(integer)', 'execute')"
got=$(q "select prosrc from pg_proc where oid = 'sim.loyalty_founder_intelligence(integer)'::regprocedure")
want=$(sed -n "/^create function sim.loyalty_founder_intelligence(p_days integer)/,/^\\\$\\\$;/p" supabase/migrations/20270129600000_sp005_founder_intelligence.sql | sed '1,/^as \$\$$/d;$d')
if [ -n "$want" ] && [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then
  ok "sim.loyalty_founder_intelligence is exactly as 20270129600000 wrote it"
else
  bad "sim.loyalty_founder_intelligence differs from 20270129600000"
fi
want_comment=$(grep "^comment on function sim.loyalty_founder_intelligence(integer) is '" supabase/migrations/20270129600000_sp005_founder_intelligence.sql | sed "s/^comment on function sim.loyalty_founder_intelligence(integer) is '//; s/';\$//; s/''/'/g")
if [ "$(q "select obj_description('sim.loyalty_founder_intelligence(integer)'::regprocedure, 'pg_proc')")" = "$want_comment" ]; then
  ok "its comment is exactly as 20270129600000 wrote it"
else
  bad "its comment differs from 20270129600000"
fi
if [ "$(q "select md5(prosrc) || '|' || coalesce(obj_description(oid, 'pg_proc'), '') || '|' || array_to_string(proacl, ',') from pg_proc where oid = 'public.app_founder_intelligence(integer)'::regprocedure")" = "$APP_BEFORE" ]; then
  ok "public.app_founder_intelligence is untouched"
else
  bad "public.app_founder_intelligence changed"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, award, ledger row, shadow entry, hold and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
