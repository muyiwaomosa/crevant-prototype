#!/usr/bin/env bash
# Tests the staging rollback of 20270127100000 (SP-PRODUCT-003 v3.1 Package C: reactions),
# scripts/db/staging-rollback-pkgc-reactions.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Package C'
SQL=scripts/db/staging-rollback-pkgc-reactions.sql
PHRASE='REMOVE STAGING PACKAGE C'
V=20270127100000
PRESENT="to_regclass('social.reactions') is not null"
NEXT_SQL=scripts/db/staging-rollback-pkgb-shadow-engine.sql
NEXT_LABEL='the Package B'
. scripts/db/rollback-ext-lib.sh
FEATURES_BEFORE=$(q "select md5(pg_get_functiondef('public.app_features()'::regprocedure))")
common_refusals
refuses_with "another function using it" "create function public.zz_uses_pkgc() returns boolean language sql as \$f\$ select social.reaction_allowed(gen_random_uuid(), gen_random_uuid()) \$f\$;" "another function uses an object of 20270127100000"
refuses_with "the switch turned on" "update ops.feature_switches set enabled = true where feature = 'reactions';" "the reactions switch was changed"
refuses_with "the switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('reactions', true, 'test', 'test');" "the reactions switch was changed"
# The setups below bypass triggers and foreign keys for that one statement, inside the test's own transaction, which is
# rolled back: they stage the state, the rollback's refusal is what is tested.
refuses_with "a take recorded" "set local session_replication_role = replica;
  insert into social.reactions (post_id, reactor_id, original_post_id, original_creator_id) values (gen_random_uuid(), gen_random_uuid(), null, gen_random_uuid());
  set local session_replication_role = origin;" "a take was made or a creator chose a setting"
refuses_with "a creator setting chosen" "set local session_replication_role = replica;
  insert into social.reaction_settings (member_id, allow) values (gen_random_uuid(), 'nobody');
  set local session_replication_role = origin;" "a take was made or a creator chose a setting"
# Every member, post, repost, pilot simulation link and every other switch is kept.
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.reposts),
                                  (select count(*) from sim.shadow_reaction_links),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'reactions'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('social.reactions') is null and to_regclass('social.reaction_settings') is null
                    and to_regclass('sim.shadow_reaction_links') is not null
                    and to_regprocedure('sim.shadow_link_reaction()') is null
                    and not exists (select 1 from pg_proc where proname in ('app_create_reaction', 'app_post_reactions', 'app_post_takes', 'app_reaction_setting',
                                                                             'app_set_reaction_setting', 'reaction_refusal', 'reaction_allowed', 'reactions_persistent'))
                    and not exists (select 1 from ops.feature_switches where feature = 'reactions')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''reactions'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'shadow_engine'
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''reactions'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ 'repost_mutes'
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, repost, pilot simulation link and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
