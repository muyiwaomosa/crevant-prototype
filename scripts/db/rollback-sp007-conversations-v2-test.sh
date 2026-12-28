#!/usr/bin/env bash
# Tests the staging rollback of 20270130400000 (SP-PRODUCT-007H Porcelain Activity, Conversations view),
# scripts/db/staging-rollback-sp007-conversations-v2.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-007H conversations v2'
SQL=scripts/db/staging-rollback-sp007-conversations-v2.sql
PHRASE='REMOVE STAGING SP007 CONVERSATIONS V2'
V=20270130400000
PRESENT="to_regprocedure('social.conversation_unread_comments(uuid, uuid)') is not null and position('conversations_beyond' in pg_get_functiondef('public.app_activity_summary()'::regprocedure)) > 0"
NEXT_SQL=scripts/db/staging-rollback-sp005-dashboard-glance.sql
NEXT_LABEL='SP-PRODUCT-005H dashboard glance'
. scripts/db/rollback-ext-lib.sh
fn() { q "select md5(prosrc) || '|' || coalesce(obj_description(oid, 'pg_proc'), '') || '|' || array_to_string(proacl, ',') from pg_proc where oid = '$1'::regprocedure"; }
UNREAD_BEFORE=$(fn 'social.conversation_unread(uuid, uuid)')
BELL_BEFORE=$(fn 'social.bell_unread_after(uuid, uuid, timestamptz)')
common_refusals
refuses_with "another function using an object" "create function public.zz_uses_sp007_conversations_v2() returns bigint language sql as \$f\$ select count(*) from social.conversation_unread_comments(null, null) \$f\$;" "another function uses an object of 20270130400000"
refuses_with "the helper missing" "drop function social.conversation_unread_comments(uuid, uuid) cascade;" "expected objects are missing"
refuses_with "the bell without conversations_beyond" "create or replace function public.app_activity_summary() returns jsonb language sql stable security definer set search_path = '' as \$f\$ select '{}'::jsonb \$f\$;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.conversation_reads), (select count(*) from social.conversation_prefs),
                                  (select count(*) from social.activity_seen), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('social.conversation_unread_comments(uuid, uuid)') is null
                    and to_regprocedure('social.conversation_unread(uuid, uuid)') is not null
                    and to_regprocedure('social.bell_unread_after(uuid, uuid, timestamptz)') is not null
                    and has_function_privilege('authenticated', 'public.app_my_conversations(integer)', 'execute')
                    and not has_function_privilege('anon', 'public.app_my_conversations(integer)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_activity_summary()', 'execute')
                    and not has_function_privilege('anon', 'public.app_activity_summary()', 'execute')"
# Each restored function: its source and its comment exactly as the earlier migration wrote them.
same_as() { # <signature> <create line> <migration file>
  local got want got_c want_c
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^$2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  got_c=$(q "select obj_description('$1'::regprocedure, 'pg_proc')")
  want_c=$(grep -F "comment on function $1 is '" "$3" | tail -1 | sed "s/^comment on function [^ ]* is '//; s/';\$//; s/''/'/g")
  if [ -n "$want" ] && [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ] && [ -n "$want_c" ] && [ "$got_c" = "$want_c" ]; then
    ok "$1 is exactly as $(basename "$3" | cut -c1-14) wrote it (source and comment)"
  else
    bad "$1 differs from $(basename "$3" | cut -c1-14)"
  fi
}
same_as 'public.app_my_conversations(integer)' 'create function public.app_my_conversations(p_limit integer default 20)' supabase/migrations/20270127200000_pkgd_conversations.sql
same_as 'public.app_activity_summary()' 'create or replace function public.app_activity_summary()' supabase/migrations/20270129400000_sp005_split_journey.sql
if [ "$(fn 'social.conversation_unread(uuid, uuid)')" = "$UNREAD_BEFORE" ] && [ "$(fn 'social.bell_unread_after(uuid, uuid, timestamptz)')" = "$BELL_BEFORE" ]; then
  ok "social.conversation_unread and social.bell_unread_after are untouched"
else
  bad "social.conversation_unread or social.bell_unread_after changed"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, conversation record, Notifications time, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
