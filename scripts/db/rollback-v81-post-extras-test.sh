#!/usr/bin/env bash
# Tests the rollback of 20270131600000 (Splitpost v8.1: a post's colour skin and long-form story),
# scripts/db/staging-rollback-v81-post-extras.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='v8.1 post extras'
SQL=scripts/db/staging-rollback-v81-post-extras.sql
PHRASE='REMOVE V81 POST EXTRAS'
V=20270131600000
PRESENT="to_regprocedure('public.app_post_extras(uuid[])') is not null"
NEXT_SQL=scripts/db/staging-rollback-v8-champions-avatars.sql
NEXT_LABEL='v8 Champions photos'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the table" "create function public.zz_uses_v81(p uuid) returns text language sql security definer as \$f\$ select story from social.post_extras where post_id = p \$f\$;" "another function uses an object of 20270131600000"
refuses_with "the read missing" "drop function public.app_post_extras(uuid[]);" "expected objects are missing"
refuses_with "reports no longer keeping the story" "$(sed -n '/^create or replace function public.app_report(/,/^\$\$;/p' supabase/migrations/20270128400000_sp004_take_report_evidence.sql)" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.post_edits),
                                  (select count(*) from ops.content_reports), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
REPORT_BEFORE=$(q "select md5(prosrc) from pg_proc where proname = 'app_report'")
check_then_apply "select to_regprocedure('public.app_post_extras(uuid[])') is null
                    and to_regprocedure('public.app_set_post_extras(uuid, text, text)') is null
                    and to_regclass('social.post_extras') is null
                    and to_regclass('social.post_extra_edits') is null
                    and to_regprocedure('public.app_report(text, uuid, text, text)') is not null
                    and position('social.post_extras' in (select prosrc from pg_proc where oid = 'public.app_report(text, uuid, text, text)'::regprocedure)) = 0
                    and to_regprocedure('public.app_post_styles(uuid[])') is not null"
if [ "$(q "select md5(prosrc) from pg_proc where proname = 'app_report'")" != "$REPORT_BEFORE" ] && q "select prosrc from pg_proc where proname = 'app_report'" | grep -q "Sequenced takes (20270128400000)"; then
  ok "app_report is 20270128400000's again"
else
  bad "app_report was not restored"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, caption edit, report, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
