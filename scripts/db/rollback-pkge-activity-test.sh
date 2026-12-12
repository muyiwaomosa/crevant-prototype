#!/usr/bin/env bash
# Tests the staging rollback of 20270127300000 (SP-PRODUCT-003 v3.1 Package E: the Activity Centre),
# scripts/db/staging-rollback-pkge-activity.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Package E'
SQL=scripts/db/staging-rollback-pkge-activity.sql
PHRASE='REMOVE STAGING PACKAGE E'
V=20270127300000
PRESENT="to_regclass('social.activity_seen') is not null"
NEXT_SQL=scripts/db/staging-rollback-pkgd-conversations.sql
NEXT_LABEL='the Package D'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_pkge() returns bigint language sql as \$f\$ select count(*) from social.activity_seen \$f\$;" "another function uses an object of 20270127300000"
refuses_with "the switch turned on" "update ops.feature_switches set enabled = true where feature = 'activity_centre';" "the activity_centre switch was changed"
refuses_with "the switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('activity_centre', true, 'test', 'test');" "the activity_centre switch was changed"
# The setup bypasses foreign keys for that one statement, inside the test's own transaction, which is rolled back.
refuses_with "a member opened Notifications" "set local session_replication_role = replica;
  insert into social.activity_seen (member_id) values (gen_random_uuid());
  set local session_replication_role = origin;" "a member opened Notifications"
# Every member, post, comment, conversation record and every other switch is kept.
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.comment_replies), (select count(*) from social.conversation_prefs),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'activity_centre'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('social.activity_seen') is null and to_regclass('social.comment_replies') is not null
                    and not exists (select 1 from pg_proc where proname in ('app_activity', 'app_activity_summary', 'app_mark_activity_seen', 'app_my_activity', 'activity_items'))
                    and to_regprocedure('public.app_my_conversations(integer)') is not null
                    and not exists (select 1 from ops.feature_switches where feature = 'activity_centre')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''activity_centre'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'conversations'
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''activity_centre'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''conversations'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, conversation record and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
