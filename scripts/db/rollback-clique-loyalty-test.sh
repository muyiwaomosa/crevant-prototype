#!/usr/bin/env bash
# Tests the staging rollback of 20270110000000 (SP-MVP-EXT-001 C2 foundations:
# the configurable Clique loyalty engine), scripts/db/staging-rollback-clique-loyalty.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh,
# newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='clique loyalty'
SQL=scripts/db/staging-rollback-clique-loyalty.sql
PHRASE='REMOVE STAGING CLIQUE LOYALTY'
V=20270110000000
PRESENT="to_regclass('sim.loyalty_awards') is not null and to_regprocedure('public.app_loyalty_award(uuid)') is not null"
NEXT_SQL=scripts/db/staging-rollback-classification-corrections.sql
NEXT_LABEL='the classification corrections'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "the switch changed" "update ops.feature_switches set enabled = true where feature = 'clique_loyalty';" "switch was changed"
refuses_with "a control change recorded" "select ops.set_loyalty_emergency('founder.test', 'rollback test', true, false, null, null);" "control changes are recorded"
refuses_with "a changed version in force" "update sim.loyalty_settings set updated_by = 'founder.test';" "configuration, the version in force or the emergency controls were changed"
refuses_with "changed emergency controls" "update sim.loyalty_emergency set updated_by = 'founder.test';" "configuration, the version in force or the emergency controls were changed"
refuses_with "a review signal recorded" "select sim.loyalty_raise_signal('other', null, null, gen_random_uuid(), '{}'::jsonb, 'rollback test');" "review signals"
refuses_with "another function using the loyalty records" "create function public.zz_uses_loyalty() returns bigint language sql as 'select count(*) from sim.loyalty_ledger';" "another function uses"
check_then_apply "select to_regclass('sim.loyalty_awards') is null and to_regclass('sim.loyalty_ledger') is null and to_regclass('sim.loyalty_configs') is null
                    and to_regprocedure('public.app_loyalty_award(uuid)') is null and to_regprocedure('sim.loyalty_award(uuid, uuid)') is null
                    and to_regprocedure('ops.set_loyalty_config(text, text, text)') is null
                    and not exists (select 1 from pg_trigger where tgname in ('reading_qualifications_loyalty', 'loyalty_post_hidden'))
                    and to_regclass('sim.reading_qualifications') is not null and to_regprocedure('public.app_reading_session_start(uuid, uuid)') is not null
                    and position('clique_loyalty' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0
                    and position('''reading_sessions'', ops.feature_on(''reading_sessions'')' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) > 0
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'feature_switches_feature_check')) !~ 'clique_loyalty'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'feature_switches_feature_check')) ~ 'reading_sessions'"
after=$(kept)
if [ "${after%|*}" = "${KEPT_BEFORE%|*}" ] && [ "${after##*|}" = "$(sed 's/,clique_loyalty=false//; s/^clique_loyalty=false,//' <<<"${KEPT_BEFORE##*|}")" ]; then
  ok "every member, post, video session and other switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
