#!/usr/bin/env bash
# Tests the staging rollback of 20270114000000 (SP-MVP-EXT-001 round 3, stream A:
# the classification gate refuses an external provider without prices),
# scripts/db/staging-rollback-classification-fail-closed.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='classification fail closed'
SQL=scripts/db/staging-rollback-classification-fail-closed.sql
PHRASE='REMOVE STAGING CLASSIFICATION FAIL CLOSED'
V=20270114000000
PRESENT="position('prices_not_set' in (select prosrc from pg_proc where oid = to_regprocedure('intel.gate(bigint)'))) > 0"
NEXT_SQL=scripts/db/staging-rollback-loyalty-structure.sql
NEXT_LABEL='the loyalty structure'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "the real provider switch on" "update ops.feature_switches set enabled = true where feature = 'classification_real_provider';" "classification_real_provider switch is on"
SETTINGS_BEFORE=$(q "select md5(row(s.*)::text) from intel.settings s")
LEDGER_BEFORE=$(q "select count(*) from intel.spend_ledger")
check_then_apply "select position('prices_not_set' in (select prosrc from pg_proc where oid = 'intel.gate(bigint)'::regprocedure)) = 0
                    and position('shadow_required' in (select prosrc from pg_proc where oid = 'intel.gate(bigint)'::regprocedure)) > 0
                    and position('real_provider_off' in (select prosrc from pg_proc where oid = 'intel.gate(bigint)'::regprocedure)) > 0
                    and obj_description('intel.gate(bigint)'::regprocedure, 'pg_proc') is null
                    and not has_function_privilege('authenticated', 'intel.gate(bigint)', 'execute')
                    and not has_function_privilege('anon', 'intel.gate(bigint)', 'execute')
                    and (intel.gate(0) ->> 'state') is not null"
if [ "$(kept)" = "$KEPT_BEFORE" ] && [ "$(q "select md5(row(s.*)::text) from intel.settings s")" = "$SETTINGS_BEFORE" ] \
   && [ "$(q "select count(*) from intel.spend_ledger")" = "$LEDGER_BEFORE" ]; then
  ok "every member, post, switch, setting and ledger entry is kept"
else
  bad "rows changed"
fi
finish
