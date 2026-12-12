#!/usr/bin/env bash
# Tests the staging rollback of 20270126900000 (SP-PRODUCT-003 v3.1 Package A: the earning rules read, membership
# interest amounts and repost mutes), scripts/db/staging-rollback-pkga-my-split.sql, against a LOCAL Supabase
# database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Package A'
SQL=scripts/db/staging-rollback-pkga-my-split.sql
PHRASE='REMOVE STAGING PACKAGE A'
V=20270126900000
PRESENT="to_regprocedure('public.app_earning_rules()') is not null"
NEXT_SQL=scripts/db/staging-rollback-pts2-video-attention.sql
NEXT_LABEL='the PTS-2 video attention time'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_pkga() returns jsonb language sql as \$f\$ select public.app_earning_rules() \$f\$;" "another function uses an object of 20270126900000"
# The setups below bypass triggers (the foreign keys and the sample guard) for that one statement, inside the test's own
# transaction, which is rolled back: they stage the state, the rollback's refusal is what is tested.
refuses_with "a Package A switch turned on" "update ops.feature_switches set enabled = true where feature = 'repost_mutes';" "a Package A switch was changed"
refuses_with "a Package A switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('membership_interest', true, 'test', 'test');" "a Package A switch was changed"
refuses_with "a Support Intent with a new amount" "set local session_replication_role = replica;
  insert into intent.support_intents (member_id, creator_id, choice) values (gen_random_uuid(), gen_random_uuid(), 'usd_15');
  set local session_replication_role = origin;" "an amount the earlier options did not allow"
refuses_with "a repost mute recorded" "set local session_replication_role = replica;
  insert into social.repost_mute_events (member_id, reposter_id, action) values (gen_random_uuid(), gen_random_uuid(), 'reposts_muted');
  set local session_replication_role = origin;" "a repost mute was recorded"
# Every member, post, Support Intent, event, follow, repost and every other switch is kept.
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts),
                                  (select count(*) || ':' || coalesce(md5(string_agg(id::text || choice, ',' order by id)), '') from intent.support_intents),
                                  (select count(*) from analytics.events), (select count(*) from social.follows), (select count(*) from social.reposts),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches
                                   where feature not in ('my_split_tabs', 'membership_interest', 'repost_mutes')))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.app_earning_rules()') is null
                    and to_regclass('social.repost_mutes') is null and to_regclass('social.repost_mute_events') is null
                    and to_regprocedure('intent.support_amount(text)') is null and to_regprocedure('sim.referral_points()') is null
                    and to_regprocedure('ops.membership_interest_report()') is null
                    and not exists (select 1 from ops.feature_switches where feature in ('my_split_tabs', 'membership_interest', 'repost_mutes'))
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ 'my_split_tabs'
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'community_champions'
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ 'repost_mutes'
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ 'community_champions'
                    and pg_get_functiondef('public.app_home_feed_page(text, timestamp with time zone, uuid, integer)'::regprocedure) !~ 'repost_mutes'
                    and pg_get_functiondef('public.app_record_support_intent(uuid, text)'::regprocedure) ~ '''usd_3'', ''usd_5'', ''usd_10'', ''not_sure'', ''withdrawn'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'intent.support_intents'::regclass and conname = 'support_intents_choice_check')) ~ 'usd_10'
                    and has_function_privilege('authenticated', 'public.app_record_support_intent(uuid, text)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_home_feed_page(text, timestamp with time zone, uuid, integer)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')
                    and not has_function_privilege('anon', 'public.app_home_feed_page(text, timestamp with time zone, uuid, integer)', 'execute')"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, Support Intent, event, follow, repost and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
