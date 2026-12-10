#!/usr/bin/env bash
# Tests the staging rollback of 20270126000000 (SP-UX-002 v1.3 — Engagement & Experience Update, S1 groundwork
# part 1), scripts/db/staging-rollback-ux13-groundwork.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='UX13 groundwork'
SQL=scripts/db/staging-rollback-ux13-groundwork.sql
PHRASE='REMOVE STAGING UX13 GROUNDWORK'
V=20270126000000
PRESENT="to_regprocedure('public.app_post_topics(uuid[])') is not null and to_regclass('social.member_interest_nodes') is not null"
NEXT_SQL=scripts/db/staging-rollback-sample-media.sql
NEXT_LABEL='the sample media'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a switch on" "update ops.feature_switches set enabled = true where feature = 'ux13_post_layout';" "switch was changed"
refuses_with "a switch history" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('community_champions', false, 'rollback test', 'founder.test');" "switch was changed"
refuses_with "feedback of a new type" "insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-4000-8000-0000d1300099', 'ux13-rollback@example.test', now(), '{}'); insert into ops.feedback (submitter_id, category, feature, body, client_request_id) values ('00000000-0000-4000-8000-0000d1300099', 'bug', 'home', 'A rollback test entry.', gen_random_uuid());" "those records are kept"
refuses_with "a member's own interest" "insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-4000-8000-0000d1300099', 'ux13-rollback@example.test', now(), '{}'); insert into social.member_interest_nodes (member_id, node_id, source) values ('00000000-0000-4000-8000-0000d1300099', 'int.food', 'member');" "those records are kept"
refuses_with "another function using it" "create function public.zz_uses_ux13() returns jsonb language sql as \$f\$ select public.app_post_topics('{}'::uuid[]) \$f\$;" "another function uses an object of 20270126000000"
CONSTRAINT_BEFORE=$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check'")
FEEDBACK_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || category || status, ',' order by id)), '') from ops.feedback")
TOPICS_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(user_id::text || topic, ',' order by user_id, topic)), '') from social.member_topics")
check_then_apply "select to_regprocedure('public.app_post_topics(uuid[])') is null
                    and to_regprocedure('public.app_my_feedback(integer)') is null
                    and to_regprocedure('public.app_founder_feedback_link(uuid, uuid)') is null
                    and to_regprocedure('social.member_interests_copy_legacy(bigint)') is null
                    and to_regclass('social.member_interest_nodes') is null and to_regclass('sim.recognition_awards') is null
                    and not exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'feedback' and column_name = 'duplicate_of')
                    and not exists (select 1 from ops.feature_switches where feature like 'ux13%' or feature in ('feedback_recognition', 'community_champions'))
                    and position('ux13' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0
                    and position('ux13_feedback' in (select prosrc from pg_proc where oid = 'public.app_feedback_submit(text, text, text, uuid)'::regprocedure)) = 0
                    and position('ux13_feedback' in (select prosrc from pg_proc where oid = 'public.app_founder_feedback_set_status(uuid, text)'::regprocedure)) = 0
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')
                    and has_function_privilege('authenticated', 'public.app_feedback_submit(text, text, text, uuid)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_founder_feedback_set_status(uuid, text)', 'execute')"
after=$(kept)
strip() { sed -E 's/(^|,)(ux13_[a-z_]+|feedback_recognition|community_champions)=false//g; s/^,//' <<<"$1"; }
if [ "${after%|*}" = "${KEPT_BEFORE%|*}" ] && [ "${after##*|}" = "$(strip "${KEPT_BEFORE##*|}")" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || category || status, ',' order by id)), '') from ops.feedback")" = "$FEEDBACK_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(user_id::text || topic, ',' order by user_id, topic)), '') from social.member_topics")" = "$TOPICS_BEFORE" ]; then
  ok "every member, post, feedback entry, legacy topic and other switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
want=$(sed -E "s/, '(ux13_[a-z_]+|feedback_recognition|community_champions)'::text//g" <<<"$CONSTRAINT_BEFORE")
got=$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check'")
if [ "$got" = "$want" ]; then ok "the switch list is restored, every other name kept in order"; else bad "the switch list is $got, expected $want"; fi
finish
