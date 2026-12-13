#!/usr/bin/env bash
# Tests the staging rollback of 20270127500000 (SP-PRODUCT-003 v3.1 Package E correction: the bell counts each thing
# once), scripts/db/staging-rollback-pkge-bell-count.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Package E bell correction'
SQL=scripts/db/staging-rollback-pkge-bell-count.sql
PHRASE='REMOVE STAGING PACKAGE E BELL FIX'
V=20270127500000
PRESENT="to_regprocedure('social.bell_unread_after(uuid, uuid, timestamptz)') is not null"
NEXT_SQL=scripts/db/staging-rollback-pkgf-pilot-split.sql
NEXT_LABEL='the Package F'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_bell() returns bigint language sql as \$f\$ select social.bell_unread_after(null, null, null) \$f\$;" "another function uses an object of 20270127500000"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.activity_seen), (select count(*) from social.conversation_reads), (select count(*) from social.conversation_prefs),
                                  (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('social.bell_unread_after(uuid, uuid, timestamptz)') is null
                    and to_regprocedure('public.app_activity_summary()') is not null
                    and to_regprocedure('public.app_mark_activity_seen()') is not null
                    and to_regprocedure('social.conversation_unread(uuid, uuid)') is not null
                    and pg_get_functiondef('public.app_activity_summary()'::regprocedure) !~ 'bell_unread_after'
                    and has_function_privilege('authenticated', 'public.app_activity_summary()', 'execute')
                    and not has_function_privilege('anon', 'public.app_activity_summary()', 'execute')
                    and obj_description('public.app_activity_summary()'::regprocedure, 'pg_proc') like 'Package E (20270127300000): the bell''s counts:%'"
RESTORED=$(q "select prosrc from pg_proc where oid = 'public.app_activity_summary()'::regprocedure")
WANT=$(sed -n '/^create function public.app_activity_summary()/,/^\$\$;/p' supabase/migrations/20270127300000_pkge_activity.sql | sed '1,/^as \$\$$/d;$d')
if [ "$(printf '%s' "$RESTORED" | sed '/^$/d')" = "$(printf '%s' "$WANT" | sed '/^$/d')" ]; then
  ok "app_activity_summary is exactly as 20270127300000 wrote it"
else
  bad "app_activity_summary differs from 20270127300000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, conversation record, Notifications time, ledger and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
