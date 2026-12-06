#!/usr/bin/env bash
# Tests the staging rollback of 20270122000000 (SP-ACT-001 R3.1 to R3.4, sample
# creator economics and isolation), scripts/db/staging-rollback-sample-economics.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Sample economics'
SQL=scripts/db/staging-rollback-sample-economics.sql
PHRASE='REMOVE STAGING SAMPLE ECONOMICS'
V=20270122000000
PRESENT="to_regclass('ops.synthetic_accounts') is not null and to_regprocedure('public.app_founder_reporting_classes(integer)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sample-creators.sql
NEXT_LABEL='the sample creators'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a recorded run" "insert into ops.sample_economics_runs (kind, actor, reason, report) values ('rehearsal', 'test', 'rollback test', '{}');" "was recorded"
refuses_with "a synthetic account" "insert into auth.users (id, email) values ('00000000-0000-4000-8000-5ec0000ff001', 'synthetic-rb@rehearsal.invalid');
insert into ops.synthetic_accounts (user_id, run_label) values ('00000000-0000-4000-8000-5ec0000ff001', 'rollback test');" "synthetic account exists"
refuses_with "another function using it" "create function public.zz_uses_managed() returns boolean language sql as \$f\$ select ops.is_managed(null) \$f\$;" "another function uses an object of 20270122000000"
# The five functions it replaced, exactly as the migrations before it wrote them (source, security, volatility,
# settings and comment), fingerprinted from a database where 20270122000000 was never applied.
FINGERPRINT="select string_agg(md5(concat_ws('|', n.nspname, p.proname, p.prosrc, p.prosecdef, p.provolatile, p.proconfig::text, obj_description(p.oid, 'pg_proc'))), ',' order by n.nspname, p.proname)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname, p.proname) in (('analytics', 'class_for'), ('ops', 'connections'), ('public', 'app_creator_insights'),
                                   ('public', 'app_founder_overview'), ('public', 'app_founder_activation'))"
BEFORE='c4b556811b81f42eaf74959fb45b0ff6,c972171ed6226c68c68d0d3bbcff6ab1,f0a58f5fd8316e916c58e949c51fc98a,5d76e71da3c391c655ff2876ee0a3019,adbab1eab276ce7cddf186f8346cb623'
ROWS_BEFORE=$(q "select concat_ws('|', (select count(*) from social.follows), (select count(*) from social.clique_members), (select count(*) from sim.points_ledger),
                                      (select count(*) from sim.loyalty_ledger), (select count(*) from sim.revenue_entries), (select count(*) from sim.settlements),
                                      (select count(*) from sim.qualifications), (select count(*) from ops.managed_accounts))")
check_then_apply "select to_regclass('ops.synthetic_accounts') is null and to_regclass('ops.sample_economics_runs') is null
                    and to_regclass('analytics.engagement_facts') is null and to_regclass('analytics.sample_creator_engagement') is null
                    and to_regclass('analytics.activation_members') is null and to_regclass('analytics.activation_measures') is null
                    and to_regclass('analytics.follow_share_by_week') is null and to_regclass('analytics.boost_reached') is null
                    and to_regprocedure('ops.is_managed(uuid)') is null and to_regprocedure('ops.is_synthetic(uuid)') is null
                    and to_regprocedure('analytics.reporting_class(uuid, uuid)') is null and to_regprocedure('ops.creator_insights(uuid, integer)') is null
                    and to_regprocedure('ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)') is null
                    and to_regprocedure('ops.sample_creator_earnings_refresh(text, uuid, text)') is null
                    and to_regprocedure('public.app_founder_reporting_classes(integer)') is null
                    and to_regprocedure('public.app_founder_sample_creators(integer)') is null
                    and to_regprocedure('public.app_founder_activation_measures()') is null
                    and to_regclass('ops.managed_accounts') is not null and to_regprocedure('ops.is_sample(uuid)') is not null
                    and to_regclass('analytics.events') is not null and to_regprocedure('sim.close_month_consolidated(date, text)') is not null
                    and has_function_privilege('authenticated', 'public.app_founder_overview()', 'execute')
                    and has_function_privilege('authenticated', 'public.app_creator_insights(integer)', 'execute')
                    and not has_function_privilege('authenticated', 'ops.connections(timestamptz, timestamptz)', 'execute')"
if [ "$(q "$FINGERPRINT")" = "$BEFORE" ]; then
  ok "the North Star, class_for, the founder overview and activation and creator insights are exactly as before it"
else
  bad "a replaced function is not exactly as before it: $(q "$FINGERPRINT")"
fi
if [ "$(kept)" = "$KEPT_BEFORE" ] \
   && [ "$(q "select concat_ws('|', (select count(*) from social.follows), (select count(*) from social.clique_members), (select count(*) from sim.points_ledger),
                                   (select count(*) from sim.loyalty_ledger), (select count(*) from sim.revenue_entries), (select count(*) from sim.settlements),
                                   (select count(*) from sim.qualifications), (select count(*) from ops.managed_accounts))")" = "$ROWS_BEFORE" ]; then
  ok "every member, post, follow, Clique membership, point, revenue entry, settlement, qualification and sample account is kept"
else
  bad "rows changed"
fi
finish
