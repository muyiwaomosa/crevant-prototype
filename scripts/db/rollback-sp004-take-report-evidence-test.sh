#!/usr/bin/env bash
# Tests the staging rollback of 20270128400000 (SP-PRODUCT-004: reports of a sequenced take keep its pieces),
# scripts/db/staging-rollback-sp004-take-report-evidence.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-004 take report evidence'
SQL=scripts/db/staging-rollback-sp004-take-report-evidence.sql
PHRASE='REMOVE STAGING SP004 TAKE REPORT EVIDENCE'
V=20270128400000
PRESENT="to_regprocedure('public.app_mod_report_segments(uuid)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp004-take-sequence.sql
NEXT_LABEL='SP-PRODUCT-004 sequenced takes'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the hold rule" "create function public.zz_uses_sp004_hold(p jsonb) returns boolean language sql as \$f\$ select ops.snapshot_holds_path(p, 'x') \$f\$;" "another function uses an object of 20270128400000"
refuses_with "a kept snapshot holding pieces" "insert into ops.content_reports (target_type, target_id, reason, priority, snapshot) values ('post', gen_random_uuid(), 'spam', false, '{\"segments\": []}');" "a kept report snapshot holds a take's pieces"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.take_segments),
                                  (select count(*) from ops.content_reports), (select count(*) from ops.media_deletions), (select count(*) from social.media_uploads),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.app_mod_report_segments(uuid)') is null
                    and to_regprocedure('ops.snapshot_holds_path(jsonb, text)') is null
                    and has_function_privilege('authenticated', 'public.app_report(text, uuid, text, text)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_mod_media_status()', 'execute')
                    and has_function_privilege('service_role', 'public.svc_media_drain_claim(integer)', 'execute')
                    and not has_function_privilege('authenticated', 'public.svc_media_drain_claim(integer)', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_report(text, uuid, text, text)' 'public.app_report(p_target_type text' supabase/migrations/20261206000000_governance.sql app_report
same 'public.svc_media_drain_claim(integer)' 'public.svc_media_drain_claim(p_limit integer' supabase/migrations/20270125000000_sample_media.sql svc_media_drain_claim
same 'public.app_mod_media_status()' 'public.app_mod_media_status()' supabase/migrations/20261127000000_post_photos.sql app_mod_media_status
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, piece, report, queued deletion, upload, ledger and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
