#!/usr/bin/env bash
# Tests the staging rollback of 20270109000000 (SP-MVP-EXT-001 B2: creator
# correction proposals, direct capabilities, the real provider gate, typed
# segments and the classifier rules),
# scripts/db/staging-rollback-classification-corrections.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='classification corrections'
SQL=scripts/db/staging-rollback-classification-corrections.sql
PHRASE='REMOVE STAGING CLASSIFICATION CORRECTIONS'
V=20270109000000
PRESENT="to_regclass('intel.label_proposals') is not null and to_regprocedure('intel.derived_candidates(uuid)') is not null and to_regprocedure('public.app_founder_set_classifier_rules(jsonb, jsonb, text)') is not null"
NEXT_SQL=scripts/db/staging-rollback-intelligence-integration.sql
NEXT_LABEL='the intelligence integration'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a changed switch" "update ops.feature_switches set enabled = true where feature = 'label_proposals';" "switch of 20270109000000 was changed"
refuses_with "changed rules" "update intel.settings set eligibility = eligibility || '{\"min_content_words\": 3}';" "rules were changed"
refuses_with "a founder record" "insert into intel.admin_events (actor, action, reason) values ('founder:test', 'rules_changed', 'rollback test');" "founder records"
refuses_with "another function using derived candidates" "create function public.zz_uses_derived() returns jsonb language sql as 'select intel.derived_candidates(null)';" "another function uses"
check_then_apply "select to_regclass('intel.label_proposals') is null and to_regclass('intel.label_proposal_events') is null
                    and to_regprocedure('intel.derived_candidates(uuid)') is null and to_regprocedure('public.app_propose_post_label(uuid, text, text, bigint, text)') is null
                    and to_regprocedure('public.app_founder_set_classifier_rules(jsonb, jsonb, text)') is null and to_regprocedure('intel.classifier_segments(uuid)') is null
                    and not exists (select 1 from information_schema.columns where table_schema = 'intel' and table_name = 'settings'
                                    and column_name in ('eligibility', 'input_slots', 'proposal_limits'))
                    and not exists (select 1 from pg_trigger where tgrelid = 'social.posts'::regclass and tgname = 'label_proposals_post_deleted')
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'post_labels_facet_check')) !~ 'capability'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'admin_events_action_check')) !~ '(proposal|rules_changed|comparison_viewed)'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'feature_switches_feature_check')) !~ '(label_proposals|classification_outcomes|classification_real_provider)'
                    and position('classification_outcomes' in (select prosrc from pg_proc where oid = 'taxonomy.classifier_snapshot()'::regprocedure)) = 0
                    and position('real_provider_off' in (select prosrc from pg_proc where oid = 'intel.gate(bigint)'::regprocedure)) = 0
                    and position('segments' in (select prosrc from pg_proc where oid = 'public.svc_classify_claim(integer)'::regprocedure)) = 0
                    and position('capability' in (select prosrc from pg_proc where oid = 'public.svc_classify_complete(bigint, uuid, jsonb)'::regprocedure)) = 0
                    and position('sensitivity' in (select prosrc from pg_proc where oid = 'public.app_my_post_labels(uuid)'::regprocedure)) = 0
                    and to_regnamespace('intel') is not null and to_regprocedure('public.app_observed_creator_profile(uuid)') is not null"
after=$(kept)
expected=$(sed -e 's/,classification_outcomes=false//' -e 's/,classification_real_provider=false//' -e 's/,label_proposals=false//' <<<"${KEPT_BEFORE##*|}")
if [ "${after%|*}" = "${KEPT_BEFORE%|*}" ] && [ "${after##*|}" = "$expected" ]; then
  ok "every member, post and other switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
