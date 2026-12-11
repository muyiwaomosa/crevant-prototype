#!/usr/bin/env bash
# Tests the staging rollback of 20270126300000 (SP-UX-002 v1.3 — Engagement & Experience Update, S4 topics, My
# Interests and Discover), scripts/db/staging-rollback-ux13-topics-interests.sql, against a LOCAL Supabase database.
# To be called by scripts/db/rollback-test.sh, newest first (wired in by the integrator, after the chain order of the
# SP-UX-002 v1.3 streams is settled).
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='UX13 topics and interests'
SQL=scripts/db/staging-rollback-ux13-topics-interests.sql
PHRASE='REMOVE STAGING UX13 TOPICS INTERESTS'
V=20270126300000
PRESENT="to_regprocedure('public.app_topic_posts(text, timestamptz, uuid, integer, text)') is not null and to_regclass('social.member_interest_settings') is not null"
NEXT_SQL=scripts/db/staging-rollback-ux13-home-measurement.sql
NEXT_LABEL='the UX13 Home measurement'
. scripts/db/rollback-ext-lib.sh
USER_SQL="insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-4000-8000-0000d1400099', 'ux13s4-rollback@example.test', now(), '{}');"
common_refusals
refuses_with "three topics on" "update ops.feature_switches set enabled = true where feature = 'ux13_three_topics';" "was changed"
refuses_with "a switch history" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('ux13_discover', false, 'rollback test', 'founder.test');" "was changed"
refuses_with "a member's own preference" "$USER_SQL insert into social.member_interest_settings (member_id, suggestions_on) values ('00000000-0000-4000-8000-0000d1400099', false);" "those records are kept"
refuses_with "an interests change in the limit log" "$USER_SQL insert into social.content_actions (member_id, action) values ('00000000-0000-4000-8000-0000d1400099', 'interests_setting');" "those records are kept"
refuses_with "another function using it" "create function public.zz_uses_ux13s4() returns jsonb language sql as \$f\$ select public.app_topic_catalog() \$f\$;" "another function uses an object of 20270126300000"
LABELS_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || node_id || source, ',' order by id)), '') from intel.post_labels")
INTERESTS_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(member_id::text || node_id, ',' order by member_id, node_id)), '') from social.member_interest_nodes")
TOPICS_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(user_id::text || topic, ',' order by user_id, topic)), '') from social.member_topics")
check_then_apply "select to_regprocedure('public.app_my_interests()') is null
                    and to_regprocedure('public.app_set_my_interests(text[], boolean, boolean)') is null
                    and to_regprocedure('public.app_topic_catalog()') is null
                    and to_regprocedure('public.app_topic_posts(text, timestamptz, uuid, integer, text)') is null
                    and to_regprocedure('public.app_popular_posts(text, integer)') is null
                    and to_regprocedure('public.app_search_all(text)') is null
                    and to_regprocedure('public.app_discover_creators(text, integer)') is null
                    and to_regprocedure('social.is_new_creator(uuid)') is null
                    and to_regprocedure('ops.topic_page_record(uuid, text, text, boolean, text)') is null
                    and to_regprocedure('ops.my_interests_on_switch()') is null
                    and to_regclass('social.member_interest_settings') is null and to_regclass('intel.post_labels_creator_node') is null
                    and not exists (select 1 from pg_trigger where tgrelid = 'ops.feature_switches'::regclass and tgname = 'feature_switches_my_interests_copy')
                    and position('interests_setting' in (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'social.content_actions'::regclass and conname = 'content_actions_action_check')) = 0
                    and position('<= 2' in (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'intel.creator_label_events'::regclass and conname = 'creator_label_events_topics_check')) > 0
                    and position('ux13' in (select prosrc from pg_proc where oid = 'public.app_set_post_labels(uuid, text, text[], text)'::regprocedure)) = 0
                    and obj_description('public.app_set_post_labels(uuid, text, text[], text)'::regprocedure, 'pg_proc') !~ '20270126300000'
                    and has_function_privilege('authenticated', 'public.app_set_post_labels(uuid, text, text[], text)', 'execute')
                    and not has_function_privilege('anon', 'public.app_set_post_labels(uuid, text, text[], text)', 'execute')
                    and to_regprocedure('public.app_post_topics(uuid[])') is not null and to_regclass('social.member_interest_nodes') is not null
                    and (select count(*) from ops.feature_switches where feature in ('ux13_three_topics', 'ux13_my_interests', 'ux13_discover')) = 3"
after=$(kept)
if [ "$after" = "$KEPT_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || node_id || source, ',' order by id)), '') from intel.post_labels")" = "$LABELS_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(member_id::text || node_id, ',' order by member_id, node_id)), '') from social.member_interest_nodes")" = "$INTERESTS_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(user_id::text || topic, ',' order by user_id, topic)), '') from social.member_topics")" = "$TOPICS_BEFORE" ]; then
  ok "every member, post, label, interest, legacy interest and switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
