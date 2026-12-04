#!/usr/bin/env bash
# Tests the staging rollback of 20270116000000 (the legacy handover: legacy
# gam2-v1 content issuance stops once clique_loyalty is enabled),
# scripts/db/staging-rollback-loyalty-legacy-handover.sql, against a LOCAL
# Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='loyalty legacy handover'
SQL=scripts/db/staging-rollback-loyalty-legacy-handover.sql
PHRASE='REMOVE STAGING LOYALTY LEGACY HANDOVER'
V=20270116000000
PRESENT="to_regclass('sim.legacy_handover') is not null and position('sim.legacy_content_stopped(p_action)' in (select prosrc from pg_proc where oid = 'sim.award_core(uuid, text, text, uuid, uuid)'::regprocedure)) > 0"
NEXT_SQL=scripts/db/staging-rollback-audience-source-privacy.sql
NEXT_LABEL='the audience source privacy'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "clique_loyalty enabled (the handover happened)" "update ops.feature_switches set enabled = true where feature = 'clique_loyalty';" "the handover has happened"
refuses_with "clique_loyalty enabled and off again" "update ops.feature_switches set enabled = true where feature = 'clique_loyalty'; update ops.feature_switches set enabled = false where feature = 'clique_loyalty';" "the handover has happened"
refuses_with "a handover undone by the owner" "update ops.feature_switches set enabled = true where feature = 'clique_loyalty'; update ops.feature_switches set enabled = false where feature = 'clique_loyalty'; select ops.restore_legacy_content_awards('owner', 'rollback test', 'RESTORE LEGACY CONTENT AWARDS');" "the handover has happened"
refuses_with "another function using it" "create function public.zz_uses_handover() returns boolean language sql as \$f\$ select sim.legacy_content_retired() \$f\$;" "another function uses an object of 20270116000000"
LEGACY_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || source_key || points, ',' order by id)), '') from sim.points_ledger")
UNREW_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(source_key || reason, ',' order by source_key)), '') from sim.unrewarded")
EVENTS_BEFORE=$(q "select count(*) from sim.economy_events")
check_then_apply "select to_regclass('sim.legacy_handover') is null
                    and to_regprocedure('sim.legacy_content_stopped(text)') is null
                    and to_regprocedure('sim.legacy_content_retired()') is null
                    and to_regprocedure('sim.retire_legacy_content(text, text)') is null
                    and to_regprocedure('sim.legacy_handover_on_switch()') is null
                    and to_regprocedure('sim.legacy_handover_guard()') is null
                    and to_regprocedure('ops.restore_legacy_content_awards(text, text, text)') is null
                    and not exists (select 1 from pg_trigger where tgrelid = 'ops.feature_switches'::regclass and tgname = 'feature_switches_legacy_handover')
                    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                    where n.nspname in ('sim', 'ops', 'public') and p.prosrc ~ 'legacy_content_(stopped|retired)')
                    and position(E'  if v_set.paused or p_member is null then\n    return;\n  end if;\n  select * into v_conn' in (select prosrc from pg_proc where oid = 'sim.award_core(uuid, text, text, uuid, uuid)'::regprocedure)) > 0
                    and position(E'    return;\n  end if;\n  if ops.policies_outstanding(p_member) then' in (select prosrc from pg_proc where oid = 'sim.award(uuid, text, text, uuid, uuid)'::regprocedure)) > 0
                    and position('legacy_content_retired' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0
                    and position('legacy_content_retired' in (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = 'sim.economy_events'::regclass and c.conname = 'economy_events_setting_check')) = 0
                    and obj_description('sim.award_core(uuid, text, text, uuid, uuid)'::regprocedure, 'pg_proc') like 'The award rules of 20261230000000 with the cap modes of 20261231800000:%Called only through sim.award.'
                    and obj_description('public.app_latest_award(uuid, text)'::regprocedure, 'pg_proc') like '%whether the Clique multiplier applied.'
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')
                    and has_function_privilege('authenticated', 'public.app_latest_award(uuid, text)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_video_session_report(uuid, jsonb, boolean)', 'execute')
                    and not has_function_privilege('authenticated', 'sim.award(uuid, text, text, uuid, uuid)', 'execute')
                    and to_regprocedure('sim.legacy_notional_interactions(timestamptz)') is null
                    and to_regprocedure('sim.legacy_comment_repeated(uuid)') is null
                    and to_regprocedure('sim.legacy_post_repeated(uuid)') is null
                    and position('from sim.points_ledger l' in (select prosrc from pg_proc where oid = 'sim.integrity_scan()'::regprocedure)) > 0
                    and position('from sim.unrewarded u' in (select prosrc from pg_proc where oid = 'sim.integrity_scan()'::regprocedure)) > 0
                    and obj_description('sim.integrity_scan()'::regprocedure, 'pg_proc') is null
                    and not has_function_privilege('authenticated', 'sim.integrity_scan()', 'execute')
                    and position('invalid_focus' in (select prosrc from pg_proc where oid = 'public.app_set_focus_intents(text[])'::regprocedure)) > 0
                    and position('superseded' in (select prosrc from pg_proc where oid = 'public.app_set_focus_intents(text[])'::regprocedure)) = 0
                    and obj_description('public.app_set_focus_intents(text[])'::regprocedure, 'pg_proc') like 'Replaces the signed-in member''s answers%'
                    and has_function_privilege('authenticated', 'public.app_set_focus_intents(text[])', 'execute')
                    and position('O2 (' in (select prosrc from pg_proc where oid = 'public.app_set_profile_details(text, text, text, text[])'::regprocedure)) = 0
                    and position('if cardinality(v_topics) > v_limit then' in (select prosrc from pg_proc where oid = 'public.app_set_profile_details(text, text, text, text[])'::regprocedure)) > 0
                    and position('O2 (' in (select prosrc from pg_proc where oid = 'public.app_set_creator_topics(text[])'::regprocedure)) = 0
                    and position('20270116000000' in obj_description('public.app_set_profile_details(text, text, text, text[])'::regprocedure, 'pg_proc')) = 0
                    and has_function_privilege('authenticated', 'public.app_set_creator_topics(text[])', 'execute')
                    and not has_function_privilege('anon', 'public.app_set_profile_details(text, text, text, text[])', 'execute')"
if [ "$(kept)" = "$KEPT_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || source_key || points, ',' order by id)), '') from sim.points_ledger")" = "$LEGACY_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(source_key || reason, ',' order by source_key)), '') from sim.unrewarded")" = "$UNREW_BEFORE" ] \
   && [ "$(q "select count(*) from sim.economy_events")" = "$EVENTS_BEFORE" ]; then
  ok "every member, post, switch, legacy ledger entry, refusal and audit record is kept"
else
  bad "rows changed"
fi
finish
