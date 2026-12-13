#!/usr/bin/env bash
# Tests the staging rollback of 20270127700000 (SP-PRODUCT-004 v1.1: the member's own posts in their Home feed),
# scripts/db/staging-rollback-sp004-home-own-posts.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Home own posts'
SQL=scripts/db/staging-rollback-sp004-home-own-posts.sql
PHRASE='REMOVE STAGING HOME OWN POSTS'
V=20270127700000
PRESENT="exists (select 1 from ops.feature_switches where feature = 'home_own_posts')"
NEXT_SQL=scripts/db/staging-rollback-pkga-earning-rules-compat.sql
NEXT_LABEL='the earning rules compatibility'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the switch" "create function public.zz_uses_sp004() returns boolean language sql as \$f\$ select ops.feature_on('home_own_posts') \$f\$;" "another function uses an object of 20270127700000"
refuses_with "the switch turned on" "update ops.feature_switches set enabled = true where feature = 'home_own_posts';" "the home_own_posts switch was changed"
refuses_with "the switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('home_own_posts', true, 'test', 'test');" "the home_own_posts switch was changed"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from analytics.home_served),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'home_own_posts'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select not exists (select 1 from ops.feature_switches where feature = 'home_own_posts')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''home_own_posts'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'pilot_split'
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''home_own_posts'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''pilot_split'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')
                    and has_function_privilege('authenticated', 'public.app_home_feed_page(text, timestamp with time zone, uuid, integer)', 'execute')
                    and not has_function_privilege('anon', 'public.app_home_page(text, timestamp with time zone, uuid, integer)', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_home_feed_page(text, timestamp with time zone, uuid, integer)' 'public.app_home_feed_page(' supabase/migrations/20270126900000_pkga_my_split_interest.sql app_home_feed_page
same 'public.app_home_page(text, timestamp with time zone, uuid, integer)' 'public.app_home_page(' supabase/migrations/20270126600000_ux13_home_recommendations.sql app_home_page
same 'public.app_features()' 'public.app_features()' supabase/migrations/20270127400000_pkgf_pilot_split.sql app_features
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, measurement record, ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
