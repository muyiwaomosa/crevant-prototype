#!/usr/bin/env bash
# Tests the staging rollback of 20270127900000 (SP-PRODUCT-004 v1.1 B1: recorded @mentions),
# scripts/db/staging-rollback-sp004-mentions.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-004 recorded mentions'
SQL=scripts/db/staging-rollback-sp004-mentions.sql
PHRASE='REMOVE STAGING SP004 MENTIONS'
V=20270127900000
PRESENT="to_regclass('social.mentions') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp004-ui-switches.sql
NEXT_LABEL='SP-PRODUCT-004 interface switches'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function reading the table" "create function public.zz_uses_sp004_mentions() returns bigint language sql as \$f\$ select count(*) from social.mentions \$f\$;" "another function uses an object of 20270127900000"
refuses_with "another function using the switch" "create function public.zz_uses_sp004_mentions_switch() returns boolean language sql as \$f\$ select ops.feature_on('mentions') \$f\$;" "another function uses an object of 20270127900000"
refuses_with "the switch turned on" "update ops.feature_switches set enabled = true where feature = 'mentions';" "the mentions switch was changed"
refuses_with "the switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('mentions', true, 'test', 'test');" "the mentions switch was changed"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'mentions'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('social.mentions') is null
                    and not exists (select 1 from pg_trigger where tgname = 'mentions_record')
                    and to_regprocedure('ops.record_mentions(text, uuid, uuid, text)') is null
                    and to_regprocedure('ops.mention_handles(text)') is null
                    and to_regprocedure('public.app_mention_suggestions(text, integer)') is null
                    and not exists (select 1 from ops.feature_switches where feature = 'mentions')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''mentions'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'composer_v2'
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''mentions'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''composer_v2'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')
                    and not has_function_privilege('authenticated', 'social.activity_items(uuid, timestamptz, integer)', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_features()' 'public.app_features()' supabase/migrations/20270127800000_sp004_ui_switches.sql app_features
same 'social.activity_items(uuid, timestamptz, integer)' 'social.activity_items(' supabase/migrations/20270127300000_pkge_activity.sql activity_items
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
