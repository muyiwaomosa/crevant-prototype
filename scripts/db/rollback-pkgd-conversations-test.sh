#!/usr/bin/env bash
# Tests the staging rollback of 20270127200000 (SP-PRODUCT-003 v3.1 Package D: conversations),
# scripts/db/staging-rollback-pkgd-conversations.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Package D'
SQL=scripts/db/staging-rollback-pkgd-conversations.sql
PHRASE='REMOVE STAGING PACKAGE D'
V=20270127200000
PRESENT="to_regclass('social.comment_replies') is not null"
NEXT_SQL=scripts/db/staging-rollback-pkgc-reactions.sql
NEXT_LABEL='the Package C'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_pkgd() returns boolean language sql as \$f\$ select social.comment_hidden(gen_random_uuid()) \$f\$;" "another function uses an object of 20270127200000"
refuses_with "the switch turned on" "update ops.feature_switches set enabled = true where feature = 'conversations';" "the conversations switch was changed"
refuses_with "the switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('conversations', true, 'test', 'test');" "the conversations switch was changed"
# The setups below bypass triggers and foreign keys for that one statement, inside the test's own transaction, which is
# rolled back: they stage the state, the rollback's refusal is what is tested.
for t in "comment_replies (comment_id, parent_id, root_id, post_id) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid())" \
         "conversation_prefs (member_id, post_id, state) values (gen_random_uuid(), gen_random_uuid(), 'muted')" \
         "conversation_reads (member_id, post_id) values (gen_random_uuid(), gen_random_uuid())" \
         "comment_pins (post_id, comment_id) values (gen_random_uuid(), gen_random_uuid())" \
         "comment_moderation (comment_id, post_id, hidden_by) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid())" \
         "comment_shares (take_post_id, comment_id, comment_author_id) values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid())"; do
  refuses_with "a row in social.${t%% *}" "set local session_replication_role = replica;
  insert into social.$t;
  set local session_replication_role = origin;" "a reply, follow choice, read mark, pin, hidden comment or shared comment was recorded"
done
# Every member, post, comment, reaction and every other switch is kept.
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.reactions),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'conversations'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('social.comment_replies') is null and to_regclass('social.conversation_prefs') is null
                    and to_regclass('social.conversation_reads') is null and to_regclass('social.comment_pins') is null
                    and to_regclass('social.comment_moderation') is null and to_regclass('social.comment_shares') is null
                    and to_regclass('social.reactions') is not null and to_regclass('social.comments') is not null
                    and not exists (select 1 from pg_proc where proname in ('app_conversation', 'app_add_conversation_comment', 'app_set_conversation_state',
                                                                             'app_mark_conversation_read', 'app_pin_comment', 'app_hide_comment', 'app_my_conversations',
                                                                             'app_create_comment_reaction', 'app_take_comments', 'comment_hidden',
                                                                             'conversation_state', 'conversation_unread'))
                    and not exists (select 1 from ops.feature_switches where feature = 'conversations')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''conversations'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'reactions'
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''conversations'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''reactions'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, reaction and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
