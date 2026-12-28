#!/usr/bin/env bash
# Tests the staging rollback of 20270128800000 (SP-PRODUCT-004A: recorded @mentions follow deletion, keeping
# moderation evidence; suggestions rank only the caller's own Clique first),
# scripts/db/staging-rollback-sp004-mention-cleanup.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-004A mention cleanup'
SQL=scripts/db/staging-rollback-sp004-mention-cleanup.sql
PHRASE='REMOVE STAGING SP004 MENTION CLEANUP'
V=20270128800000
PRESENT="to_regprocedure('ops.release_mentions(text, uuid)') is not null and to_regprocedure('ops.mention_item_held(text, uuid)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp004-clique-limit.sql
NEXT_LABEL='SP-PRODUCT-004 My Clique limit'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the hold rule" "create function public.zz_uses_sp004_mention_hold() returns boolean language sql as \$f\$ select ops.mention_item_held('post', gen_random_uuid()) \$f\$;" "another function uses an object of 20270128800000"
refuses_with "another function releasing mentions" "create function public.zz_uses_sp004_mention_release() returns integer language sql as \$f\$ select ops.release_mentions('post', gen_random_uuid()) \$f\$;" "another function uses an object of 20270128800000"
refuses_with "a trigger missing" "drop trigger mentions_follow_removal on social.comments;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.mentions), (select count(*) from ops.content_reports),
                                  (select count(*) from ops.content_reports where snapshot is not null),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('ops.mention_item_held(text, uuid)') is null
                    and to_regprocedure('ops.mention_item_deleted(text, uuid)') is null
                    and to_regprocedure('ops.release_mentions(text, uuid)') is null
                    and to_regprocedure('ops.mentions_follow_deletion()') is null
                    and not exists (select 1 from pg_trigger where tgname in ('mentions_follow_deletion', 'mentions_follow_removal'))
                    and (select count(*) from pg_trigger where tgname = 'mentions_record' and not tgisinternal and tgrelid in ('social.posts'::regclass, 'social.comments'::regclass)) = 2
                    and to_regclass('social.mentions') is not null
                    and has_function_privilege('authenticated', 'public.app_mention_suggestions(text, integer)', 'execute')
                    and not has_function_privilege('anon', 'public.app_mention_suggestions(text, integer)', 'execute')
                    and has_function_privilege('service_role', 'ops.purge_expired_report_data(integer)', 'execute')
                    and not has_function_privilege('authenticated', 'ops.purge_expired_report_data(integer)', 'execute')
                    and obj_description('ops.purge_expired_report_data(integer)'::regprocedure, 'pg_proc') is null
                    and obj_description('public.app_mention_suggestions(text, integer)'::regprocedure, 'pg_proc') !~ '20270128800000'"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'ops.purge_expired_report_data(integer)' 'ops.purge_expired_report_data(' supabase/migrations/20261124000000_moderation.sql purge_expired_report_data
same 'public.app_mention_suggestions(text, integer)' 'public.app_mention_suggestions(' supabase/migrations/20270127900000_sp004_mentions.sql app_mention_suggestions
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, mention row, report, ledger and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
