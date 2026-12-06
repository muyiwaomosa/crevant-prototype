#!/usr/bin/env bash
# Tests the staging rollback of 20270124200000 (SP-ACT-001 R3.2 defect fix:
# the synthetic settlement rehearsal records each synthetic fan's member
# document acceptances before its membership),
# scripts/db/staging-rollback-rehearsal-acceptance-order.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Rehearsal acceptance order'
SQL=scripts/db/staging-rollback-rehearsal-acceptance-order.sql
PHRASE='REMOVE STAGING REHEARSAL ACCEPTANCE ORDER'
V=20270124200000
PRESENT="coalesce(obj_description(to_regprocedure('ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)'), 'pg_proc'), '') like '%20270124200000%'"
NEXT_SQL=scripts/db/staging-rollback-creator-insights-thresholds.sql
NEXT_LABEL='the creator insights thresholds'
. scripts/db/rollback-ext-lib.sh
common_refusals
# The rehearsal exactly as 20270122000000 wrote it: source and comment, fingerprinted from that migration's text.
FINGERPRINT="select md5(concat_ws('|', p.prosrc, obj_description(p.oid, 'pg_proc'))) from pg_proc p where p.oid = 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)'::regprocedure"
BEFORE='b4604edcc5749a8a833329760f44d92f'
ROWS_BEFORE=$(q "select concat_ws('|', (select count(*) from ops.member_access), (select count(*) from ops.policy_acceptances),
                                      (select count(*) from ops.policy_requirements), (select count(*) from ops.sample_economics_runs),
                                      (select count(*) from ops.managed_accounts))")
check_then_apply "select ($PRESENT) is false
                    and (select p.prosecdef and p.provolatile = 'v' and p.proconfig::text like '%search_path=%' from pg_proc p
                         where p.oid = 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)'::regprocedure)
                    and not has_function_privilege('authenticated', 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)', 'execute')
                    and not has_function_privilege('anon', 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)', 'execute')
                    and not has_function_privilege('service_role', 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)', 'execute')"
if [ "$(q "$FINGERPRINT")" = "$BEFORE" ]; then
  ok "the rehearsal is exactly as 20270122000000 wrote it, with its comment"
else
  bad "the rehearsal is not exactly as before: $(q "$FINGERPRINT")"
fi
if [ "$(kept)" = "$KEPT_BEFORE" ] \
   && [ "$(q "select concat_ws('|', (select count(*) from ops.member_access), (select count(*) from ops.policy_acceptances),
                                   (select count(*) from ops.policy_requirements), (select count(*) from ops.sample_economics_runs),
                                   (select count(*) from ops.managed_accounts))")" = "$ROWS_BEFORE" ]; then
  ok "every member, acceptance, required document, rehearsal report, sample account and switch is kept"
else
  bad "rows changed"
fi
finish
