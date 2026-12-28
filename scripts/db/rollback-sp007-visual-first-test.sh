#!/usr/bin/env bash
# Tests the staging rollback of 20270130500000 (SP-PRODUCT-007 visual first),
# scripts/db/staging-rollback-sp007-visual-first.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-007 visual first'
SQL=scripts/db/staging-rollback-sp007-visual-first.sql
PHRASE='REMOVE STAGING SP007 VISUAL FIRST'
V=20270130500000
PRESENT="to_regprocedure('social.post_listable(uuid)') is not null and exists (select 1 from ops.feature_switches where feature = 'visual_first')"
NEXT_SQL=scripts/db/staging-rollback-sp007-conversations-v2.sql
NEXT_LABEL='SP-PRODUCT-007H conversations v2'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the helper" "create function public.zz_uses_sp007_visual_first() returns boolean language sql as \$f\$ select social.post_listable(null) \$f\$;" "another function uses an object of 20270130500000"
refuses_with "another function reading the switch" "create function public.zz_reads_visual_first() returns boolean language sql as \$f\$ select ops.feature_on('visual_first') \$f\$;" "another function uses an object of 20270130500000"
refuses_with "the switch turned on" "update ops.feature_switches set enabled = true where feature = 'visual_first';" "the visual_first switch was changed"
refuses_with "the switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('visual_first', true, 'test', 'test');" "the visual_first switch was changed"
refuses_with "the helper missing" "drop function social.post_listable(uuid) cascade;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.reactions),
                                  (select count(*) from social.comments), (select count(*) from social.reposts), (select count(*) from social.likes),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'visual_first'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('social.post_listable(uuid)') is null
                    and not exists (select 1 from ops.feature_switches where feature = 'visual_first')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''visual_first'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'activity_feed'
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''visual_first'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''activity_feed'''
                    and not exists (select 1 from pg_proc where prosrc ~ '(\mpost_listable\M|visual_first)')
                    and has_function_privilege('authenticated', 'public.app_create_post(text, uuid)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_home_feed_page(text, timestamp with time zone, uuid, integer)', 'execute')
                    and not has_function_privilege('anon', 'public.app_member_posts_page(uuid, timestamp with time zone, uuid, integer)', 'execute')"
# Each restored function: its source exactly as the earlier migration wrote it (comments and grants were never changed).
same_src() { # <signature> <create line prefix> <migration file>
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(awk -v start="$2" 'index($0, start) == 1 {p = 1; n++} p && n {buf = buf $0 "\n"} p && /^\$\$;/ {p = 0; last = buf; buf = ""} END {printf "%s", last}' "$3" | sed '1,/^as \$\$$/d;$d')
  if [ -n "$want" ] && [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then
    ok "$1 is exactly as $(basename "$3" | cut -c1-14) wrote it"
  else
    bad "$1 differs from $(basename "$3" | cut -c1-14)"
  fi
}
M=supabase/migrations
same_src 'public.app_create_post(text)' 'create function public.app_create_post(p_body text)' $M/20261117000000_social_core.sql
same_src 'public.app_create_post(text, uuid)' 'create function public.app_create_post(p_body text, p_request_id uuid)' $M/20261119000000_publishing_request_ids.sql
same_src 'public.app_create_reaction(uuid, text, uuid, uuid, text)' 'create function public.app_create_reaction(' $M/20270127100000_pkgc_reactions.sql
same_src 'public.app_home_feed_page(text, timestamp with time zone, uuid, integer)' 'create or replace function public.app_home_feed_page(' $M/20270127700000_sp004_home_own_posts.sql
same_src 'public.app_discover_feed(text, integer)' 'create or replace function public.app_discover_feed(' $M/20270118100000_discover_eligibility.sql
same_src 'discover.rank(uuid, integer, jsonb)' 'create or replace function discover.rank(' $M/20270118100000_discover_eligibility.sql
same_src 'ops.home_suggest(uuid, text, uuid[], integer, timestamp with time zone, timestamp with time zone)' 'create function ops.home_suggest(' $M/20270126600000_ux13_home_recommendations.sql
same_src 'public.app_member_post_counts(uuid)' 'create function public.app_member_post_counts(' $M/20270129000000_sp005_interface.sql
same_src 'public.app_discover_people(text, text, integer)' 'create or replace function public.app_discover_people(' $M/20261231000000_discovery_corrections.sql
same_src 'public.app_features()' 'create or replace function public.app_features()' $M/20270129800000_sp005_sequenced_mentions.sql
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, take, comment, repost, like, ledger row and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
