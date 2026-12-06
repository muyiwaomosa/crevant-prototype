#!/usr/bin/env bash
# Tests the staging rollback of 20270124000000 (SP-ACT-001 F13, founder
# activity separately identifiable in the business validation reports),
# scripts/db/staging-rollback-founder-reporting-identity.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Founder reporting identity'
SQL=scripts/db/staging-rollback-founder-reporting-identity.sql
PHRASE='REMOVE STAGING FOUNDER REPORTING IDENTITY'
V=20270124000000
PRESENT="position('founder_activity' in (select p.prosrc from pg_proc p where p.oid = 'ops.reporting_classes_report(integer)'::regprocedure)) > 0
         and position('founder_activity' in (select p.prosrc from pg_proc p where p.oid = 'ops.activation_measures_report()'::regprocedure)) > 0"
NEXT_SQL=scripts/db/staging-rollback-referral-visibility.sql
NEXT_LABEL='the referral visibility'
. scripts/db/rollback-ext-lib.sh
common_refusals
# The two report functions and the two founder descriptions exactly as 20270122000000 wrote them: source and comment,
# fingerprinted from that migration's text.
FINGERPRINT="select string_agg(md5(concat_ws('|', p.prosrc, obj_description(p.oid, 'pg_proc'))), ',' order by p.proname)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname, p.proname) in (('ops', 'activation_measures_report'), ('ops', 'reporting_classes_report'))"
BEFORE='c382e918524fd57a9837f2741e74e061,2fa45c4a265f83f59a521e06f11e2f74'
COMMENTS="select string_agg(md5(obj_description(p.oid, 'pg_proc')), ',' order by p.proname)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('app_founder_activation_measures', 'app_founder_reporting_classes')"
COMMENTS_BEFORE='802b6954897e3ca3a733b500212bbe78,9290b1a44c71b15c01fe011e78bfae61'
ROWS_BEFORE=$(q "select concat_ws('|', (select count(*) from ops.member_access), (select count(*) from social.follows), (select count(*) from sim.points_ledger),
                                      (select count(*) from sim.loyalty_ledger), (select count(*) from sim.settlements), (select count(*) from sim.qualifications))")
check_then_apply "select position('founder_activity' in (select p.prosrc from pg_proc p where p.oid = 'ops.reporting_classes_report(integer)'::regprocedure)) = 0
                    and position('founder_activity' in (select p.prosrc from pg_proc p where p.oid = 'ops.activation_measures_report()'::regprocedure)) = 0
                    and (select p.prosecdef and p.proconfig::text like '%search_path=%' from pg_proc p where p.oid = 'ops.reporting_classes_report(integer)'::regprocedure)
                    and (select p.prosecdef and p.proconfig::text like '%search_path=%' from pg_proc p where p.oid = 'ops.activation_measures_report()'::regprocedure)
                    and not has_function_privilege('authenticated', 'ops.reporting_classes_report(integer)', 'execute')
                    and not has_function_privilege('service_role', 'ops.activation_measures_report()', 'execute')
                    and has_function_privilege('authenticated', 'public.app_founder_reporting_classes(integer)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_founder_activation_measures()', 'execute')
                    and not has_function_privilege('anon', 'public.app_founder_reporting_classes(integer)', 'execute')
                    and to_regclass('analytics.engagement_facts') is not null and to_regclass('analytics.activation_members') is not null"
if [ "$(q "$FINGERPRINT")" = "$BEFORE" ] && [ "$(q "$COMMENTS")" = "$COMMENTS_BEFORE" ]; then
  ok "the two report functions and the founder descriptions are exactly as 20270122000000 wrote them"
else
  bad "a restored function is not exactly as 20270122000000 wrote it: $(q "$FINGERPRINT") / $(q "$COMMENTS")"
fi
if [ "$(kept)" = "$KEPT_BEFORE" ] \
   && [ "$(q "select concat_ws('|', (select count(*) from ops.member_access), (select count(*) from social.follows), (select count(*) from sim.points_ledger),
                                   (select count(*) from sim.loyalty_ledger), (select count(*) from sim.settlements), (select count(*) from sim.qualifications))")" = "$ROWS_BEFORE" ]; then
  ok "every member, post, follow, point, settlement, qualification and switch is kept"
else
  bad "rows changed"
fi
finish
