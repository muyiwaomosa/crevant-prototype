#!/usr/bin/env bash
# Tests the staging rollback of 20270129000000 (SP-PRODUCT-005 interface foundations),
# scripts/db/staging-rollback-sp005-interface.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005 interface foundations'
SQL=scripts/db/staging-rollback-sp005-interface.sql
PHRASE='REMOVE STAGING SP005 INTERFACE'
V=20270129000000
PRESENT="to_regclass('social.activity_read') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp004-mention-recipient-acceptance.sql
NEXT_LABEL='SP-PRODUCT-004A mention recipient acceptance'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using a switch" "create function public.zz_uses_sp005_switch() returns boolean language sql as \$f\$ select ops.feature_on('activity_feed') \$f\$;" "another function uses an object of 20270129000000"
refuses_with "another function using the read state" "create function public.zz_uses_sp005_reads() returns bigint language sql as \$f\$ select count(*) from social.activity_item_reads \$f\$;" "another function uses an object of 20270129000000"
refuses_with "a switch turned on and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('profile_reactions', true, 'test', 'test');" "an SP-PRODUCT-005 interface switch was changed"
refuses_with "a member's read state" "insert into social.activity_read (member_id, read_through) select id, now() from auth.users limit 1;" "a member has Activity read state"
refuses_with "the item reads table missing" "drop table social.activity_item_reads;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.reactions), (select count(*) from social.reposts), (select count(*) from social.activity_seen),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches
                                   where feature not in ('reaction_identity', 'profile_reactions', 'activity_feed')))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select not exists (select 1 from ops.feature_switches where feature in ('reaction_identity', 'profile_reactions', 'activity_feed'))
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''(reaction_identity|profile_reactions|activity_feed)'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ '''video_autoplay'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''(reaction_identity|profile_reactions|activity_feed)'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''video_autoplay'''
                    and to_regclass('social.activity_read') is null and to_regclass('social.activity_item_reads') is null
                    and to_regprocedure('public.app_member_posts_kind_page(uuid, text, timestamptz, uuid, integer)') is null
                    and to_regprocedure('public.app_member_post_counts(uuid)') is null
                    and to_regprocedure('public.app_activity_feed(timestamptz, integer)') is null
                    and to_regprocedure('public.app_mark_activity_read(text[])') is null
                    and to_regprocedure('public.app_mark_all_activity_read()') is null
                    and to_regprocedure('social.activity_item_key(text, timestamptz, uuid, uuid, uuid)') is null
                    and to_regprocedure('public.app_member_posts_page(uuid, timestamptz, uuid, integer)') is not null
                    and to_regprocedure('public.app_activity(timestamptz, integer)') is not null
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_features()' 'public.app_features()' supabase/migrations/20270128600000_sp004_video_autoplay.sql app_features
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, reaction, repost, notification record, ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
