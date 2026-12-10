#!/usr/bin/env bash
# Tests the staging rollback of 20270126600000 (SP-UX-002 v1.3 — Engagement & Experience Update, S5 Home
# recommendations, coverage protection and reach evaluation), scripts/db/staging-rollback-ux13-home-recommendations.sql,
# against a LOCAL Supabase database. To be called by scripts/db/rollback-test.sh, newest first (wired in by the
# integrator, after the chain order of the SP-UX-002 v1.3 streams is settled).
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='UX13 home recommendations'
SQL=scripts/db/staging-rollback-ux13-home-recommendations.sql
PHRASE='REMOVE STAGING UX13 HOME RECOMMENDATIONS'
V=20270126600000
PRESENT="to_regprocedure('public.app_home_show_fewer(text)') is not null and to_regclass('ops.home_alerts') is not null"
NEXT_SQL=scripts/db/staging-rollback-ux13-champions.sql
NEXT_LABEL='the UX13 Community Champions'
. scripts/db/rollback-ext-lib.sh
USER_SQL="insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-4000-8000-0000d1500099', 'ux13s5-rollback@example.test', now(), '{}');"
common_refusals
refuses_with "suggestions on" "update ops.feature_switches set enabled = true where feature = 'ux13_home_suggestions';" "is on"
refuses_with "an automatic suspension recorded" "insert into ops.home_alerts (kind, reason, suspended) values ('coverage', 'rollback test', true);" "that record is kept"
refuses_with "a changed comparison share" "update ops.ux13_settings set reach_comparison_share = 0.2;" "comparison share was changed"
refuses_with "a member's snooze" "$USER_SQL insert into social.member_topic_snoozes (member_id, node_id, snoozed_until) values ('00000000-0000-4000-8000-0000d1500099', 'top.x', now() + interval '30 days');" "those records are kept"
refuses_with "a Show fewer in the limit log" "$USER_SQL insert into social.content_actions (member_id, action) values ('00000000-0000-4000-8000-0000d1500099', 'home_fewer');" "those records are kept"
refuses_with "a follow from a suggestion" "$USER_SQL insert into social.follow_events (follower_id, creator_id, action, source) select '00000000-0000-4000-8000-0000d1500099', id, 'followed', 'suggestion' from auth.users where id <> '00000000-0000-4000-8000-0000d1500099' limit 1;" "followed from a suggestion"
refuses_with "another function using it" "create function public.zz_uses_ux13s5() returns jsonb language sql as \$f\$ select public.app_founder_home_recommendations() \$f\$;" "another function uses an object of 20270126600000"
FEED_BEFORE=$(q "select md5(prosrc) from pg_proc where oid = 'public.app_home_feed_page(text, timestamptz, uuid, integer)'::regprocedure")
# The daily records are numbers only and go with their tables.
q "select ops.home_daily_check()" >/dev/null
check_then_apply "select to_regprocedure('public.app_home_show_fewer(text)') is null
                    and to_regprocedure('public.app_founder_home_recommendations()') is null
                    and to_regprocedure('ops.home_suggest(uuid, text, uuid[], integer, timestamptz, timestamptz)') is null
                    and to_regprocedure('ops.home_suspend(text, text, jsonb)') is null
                    and to_regprocedure('ops.home_coverage_check(uuid, uuid[], uuid[])') is null
                    and to_regprocedure('ops.home_topic_labels(uuid[])') is null
                    and to_regprocedure('ops.home_daily_check(date)') is null
                    and to_regprocedure('analytics.home_reach_evaluate(date)') is null
                    and to_regclass('ops.home_alerts') is null and to_regclass('analytics.home_reach_states') is null
                    and to_regclass('social.member_topic_snoozes') is null
                    and to_regclass('analytics.home_mix_daily') is null
                    and to_regprocedure('ops.home_mix_record(uuid, text, integer, integer, integer)') is null
                    and to_regprocedure('ops.post_topic_counts(integer)') is null
                    and to_regprocedure('ops.home_measures_report(integer)') is null
                    and position('suggestion' in (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'social.follow_events'::regclass and conname = 'follow_events_source')) = 0
                    and position('''block''' in (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'social.follow_events'::regclass and conname = 'follow_events_source')) > 0
                    and obj_description('public.app_follow(uuid, text)'::regprocedure, 'pg_proc') = 'Follows a member, recording where the follow started. Following someone never adds them to the Clique.'
                    and not exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'ux13_settings' and column_name = 'reach_comparison_share')
                    and position('home_fewer' in (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'social.content_actions'::regclass and conname = 'content_actions_action_check')) = 0
                    and pg_get_function_result('public.app_home_page(text, timestamptz, uuid, integer)'::regprocedure)
                        = pg_get_function_result('public.app_home_feed_page(text, timestamptz, uuid, integer)'::regprocedure)
                    and position('home_suggest' in (select prosrc from pg_proc where oid = 'public.app_home_page(text, timestamptz, uuid, integer)'::regprocedure)) = 0
                    and position('ops.home_record' in (select prosrc from pg_proc where oid = 'public.app_home_page(text, timestamptz, uuid, integer)'::regprocedure)) > 0
                    and obj_description('public.app_home_page(text, timestamptz, uuid, integer)'::regprocedure, 'pg_proc') !~ '20270126600000'
                    and has_function_privilege('authenticated', 'public.app_home_page(text, timestamptz, uuid, integer)', 'execute')
                    and not has_function_privilege('anon', 'public.app_home_page(text, timestamptz, uuid, integer)', 'execute')
                    and to_regclass('ops.ux13_settings') is not null and to_regclass('social.member_interest_settings') is not null"
if [ "$(kept)" = "$KEPT_BEFORE" ]; then ok "every member, post, video session and switch is kept"; else bad "rows changed: $KEPT_BEFORE then $(kept)"; fi
if [ "$(q "select md5(prosrc) from pg_proc where oid = 'public.app_home_feed_page(text, timestamptz, uuid, integer)'::regprocedure")" = "$FEED_BEFORE" ]; then
  ok "app_home_feed_page is exactly as it was"
else
  bad "app_home_feed_page changed"
fi
# app_home_page is exactly the definition of 20270126100000.
EXPECTED=$({ echo; awk '/^create function public.app_home_page/,/^\$\$;/' supabase/migrations/20270126100000_ux13_home_measurement.sql | sed -n '/^as \$\$/,/^\$\$;/p' | sed '1d;$d'; } | md5sum | cut -d' ' -f1)
ACTUAL=$(q "select md5(prosrc) from pg_proc where oid = 'public.app_home_page(text, timestamptz, uuid, integer)'::regprocedure")
if [ "$ACTUAL" = "$EXPECTED" ]; then ok "app_home_page is exactly as 20270126100000 wrote it"; else bad "app_home_page differs from 20270126100000 ($ACTUAL, $EXPECTED)"; fi
# app_follow is exactly the definition of 20261204000000.
EXPECTED=$({ echo; awk '/^create or replace function public.app_follow/,/^\$\$;/' supabase/migrations/20261204000000_previews_and_search.sql | sed -n '/^as \$\$/,/^\$\$;/p' | sed '1d;$d'; } | md5sum | cut -d' ' -f1)
ACTUAL=$(q "select md5(prosrc) from pg_proc where oid = 'public.app_follow(uuid, text)'::regprocedure")
if [ "$ACTUAL" = "$EXPECTED" ]; then ok "app_follow is exactly as 20261204000000 wrote it"; else bad "app_follow differs from 20261204000000 ($ACTUAL, $EXPECTED)"; fi
finish
