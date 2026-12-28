#!/usr/bin/env bash
# Tests the staging rollback of 20270130300000 (SP-PRODUCT-005H founder dashboard, at a glance),
# scripts/db/staging-rollback-sp005-dashboard-glance.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005H dashboard glance'
SQL=scripts/db/staging-rollback-sp005-dashboard-glance.sql
PHRASE='REMOVE STAGING SP005 DASHBOARD GLANCE'
V=20270130300000
PRESENT="to_regprocedure('public.app_founder_glance(integer)') is not null and to_regprocedure('sim.loyalty_founder_glance_report(integer)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp005-dashboard-components.sql
NEXT_LABEL='SP-PRODUCT-005H dashboard components'
. scripts/db/rollback-ext-lib.sh
fn() { q "select md5(prosrc) || '|' || coalesce(obj_description(oid, 'pg_proc'), '') || '|' || array_to_string(proacl, ',') from pg_proc where oid = '$1'::regprocedure"; }
APP_BEFORE=$(fn 'public.app_founder_intelligence(integer)')
REPORT_BEFORE=$(fn 'sim.loyalty_founder_intelligence(integer)')
GROUPS_BEFORE=$(fn 'sim.loyalty_founder_groups()')
common_refusals
refuses_with "another function using an object" "create function public.zz_uses_sp005_dashboard_glance() returns jsonb language sql as \$f\$ select sim.loyalty_founder_glance_report(28) \$f\$;" "another function uses an object of 20270130300000"
refuses_with "the read missing" "drop function public.app_founder_glance(integer);" "expected objects are missing"
refuses_with "the report not reading the account groups" "create or replace function sim.loyalty_founder_glance_report(p_days integer) returns jsonb language sql stable security definer set search_path = '' as \$f\$ select '{}'::jsonb \$f\$;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from sim.loyalty_awards),
                                  (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger), (select count(*) from ops.waitlist),
                                  (select count(*) from ops.invitations), (select count(*) from social.clique_members),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.app_founder_glance(integer)') is null
                    and to_regprocedure('sim.loyalty_founder_glance_report(integer)') is null
                    and to_regprocedure('sim.loyalty_founder_verdicts(jsonb, jsonb, jsonb)') is null
                    and to_regprocedure('sim.loyalty_founder_limits(integer)') is null
                    and to_regprocedure('ops.founder_glance_waitlist(integer)') is null
                    and to_regprocedure('ops.founder_glance_population(integer, uuid[])') is null
                    and to_regprocedure('sim.loyalty_founder_award_rows(uuid[], timestamptz)') is null
                    and to_regprocedure('sim.loyalty_founder_groups()') is not null
                    and to_regprocedure('sim.loyalty_founder_intelligence(integer)') is not null
                    and to_regprocedure('public.app_founder_intelligence(integer)') is not null"
if [ "$(fn 'public.app_founder_intelligence(integer)')" = "$APP_BEFORE" ] && [ "$(fn 'sim.loyalty_founder_intelligence(integer)')" = "$REPORT_BEFORE" ] \
   && [ "$(fn 'sim.loyalty_founder_groups()')" = "$GROUPS_BEFORE" ]; then
  ok "public.app_founder_intelligence, the report and the groups are untouched"
else
  bad "public.app_founder_intelligence, the report or the groups changed"
fi
want=$(sed -n "/^create function sim.loyalty_founder_groups()/,/^\\\$\\\$;/p" supabase/migrations/20270129600000_sp005_founder_intelligence.sql | sed '1,/^as \$\$$/d;$d')
got=$(q "select prosrc from pg_proc where oid = 'sim.loyalty_founder_groups()'::regprocedure")
if [ -n "$want" ] && [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then
  ok "sim.loyalty_founder_groups is still exactly as 20270129600000 wrote it"
else
  bad "sim.loyalty_founder_groups differs from 20270129600000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, award, ledger row, application, invitation, Clique membership and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
