#!/usr/bin/env bash
# Tests the staging rollback of 20270128200000 (SP-PRODUCT-004 v1.1 2.7: creator styling),
# scripts/db/staging-rollback-sp004-creator-styling.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-004 creator styling'
SQL=scripts/db/staging-rollback-sp004-creator-styling.sql
PHRASE='REMOVE STAGING SP004 CREATOR STYLING'
V=20270128200000
PRESENT="to_regclass('social.post_styles') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp004-take-switches.sql
NEXT_LABEL='SP-PRODUCT-004 take switches'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the table" "create function public.zz_uses_sp004_post_styles() returns bigint language sql as \$f\$ select count(*) from social.post_styles \$f\$;" "another function uses an object of 20270128200000"
refuses_with "the switch turned on" "update ops.feature_switches set enabled = true where feature = 'creator_styling';" "the creator_styling switch was changed"
refuses_with "the switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('creator_styling', true, 'test', 'test');" "the creator_styling switch was changed"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.reactions),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'creator_styling'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('social.post_styles') is null
                    and to_regprocedure('public.app_set_post_style(uuid, jsonb)') is null
                    and to_regprocedure('public.app_post_styles(uuid[])') is null
                    and to_regprocedure('social.valid_post_style(jsonb, text)') is null
                    and not exists (select 1 from ops.feature_switches where feature = 'creator_styling')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''creator_styling'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ '''take_capture'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''creator_styling'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''take_capture'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_features()' 'public.app_features()' supabase/migrations/20270128100000_sp004_take_switches.sql app_features
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, take, ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
