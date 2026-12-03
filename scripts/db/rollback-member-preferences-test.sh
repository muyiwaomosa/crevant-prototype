#!/usr/bin/env bash
# Tests the staging rollback of 20270108000000 (SP-MVP-EXT-001 round 2,
# stream A2: taxonomy v0.2 structure, member preferences, creator profile
# privacy, the P18 opt-in), scripts/db/staging-rollback-member-preferences.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh,
# newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='member preferences'
SQL=scripts/db/staging-rollback-member-preferences.sql
PHRASE='REMOVE STAGING MEMBER PREFERENCES'
V=20270108000000
PRESENT="to_regprocedure('public.app_set_member_introduction(text[])') is not null and to_regclass('signals.observed_summary_consents') is not null and to_regprocedure('taxonomy.review_mapping(bigint, text, text, text, text, text, text, text)') is not null"
NEXT_SQL=scripts/db/staging-rollback-intelligence-integration.sql
NEXT_LABEL='the intelligence integration'
. scripts/db/rollback-ext-lib.sh
# The definitions the rollback must put back, as the earlier migrations left them.
FNS="array['taxonomy.guard()', 'taxonomy.load_version(jsonb, text, text)', 'public.app_taxonomy()', 'focus.member_view(uuid, boolean)',
  'public.app_set_focus_areas(jsonb)', 'public.app_clear_my_focus()', 'ops.reapply_focus_deletions(jsonb, timestamptz)',
  'public.app_set_profile_details(text, text, text, text[])', 'public.app_set_creator_topics(text[])',
  'taxonomy.creator_profile_view(uuid, boolean)', 'public.app_set_creator_profile(jsonb)', 'public.app_observed_creator_profile(uuid)']"
common_refusals
refuses_with "the switch changed" "update ops.feature_switches set enabled = true where feature = 'member_preferences';" "switch was changed"
refuses_with "an introduction stored" "insert into focus.member_introduction (member_id, choice) select id, 'connect' from public.profiles limit 1;" "introductions, observed summary decisions"
refuses_with "an opt-in recorded" "insert into signals.observed_summary_consents (user_id, scope, action, consent_text_id) select id, 'recommendation_signal', 'opt_in', 'test-v1' from public.profiles limit 1;" "introductions, observed summary decisions"
refuses_with "an intention type stored" "alter table taxonomy.nodes disable trigger user; insert into taxonomy.versions (release, loaded_by) values ('rb-test', 'test'); insert into taxonomy.nodes (version_id, id, kind, label, intention_type) select max(id), 'goal.rb.test', 'focus_area', 'Test', 'achieve' from taxonomy.versions;" "would be lost"
refuses_with "another function using the signal" "create function public.zz_uses_signal() returns boolean language sql as 'select signals.observed_summary_allowed(null)';" "another function uses"
check_then_apply "select to_regprocedure('public.app_set_member_introduction(text[])') is null and to_regnamespace('signals') is null
                    and to_regclass('focus.member_introduction') is null and to_regprocedure('taxonomy.selection_limit(text)') is null
                    and to_regprocedure('taxonomy.review_mapping(bigint, text, text, text, text, text, text, text)') is null
                    and not exists (select 1 from pg_attribute where attrelid = 'taxonomy.mappings'::regclass and attname in ('review_status', 'strength', 'context_condition') and not attisdropped)
                    and not exists (select 1 from pg_attribute where attrelid = 'taxonomy.nodes'::regclass and attname = 'intention_type' and not attisdropped)
                    and not exists (select 1 from ops.feature_switches where feature in ('member_preferences', 'observed_summary_consent'))
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'deletion_register_kind_check')) !~ 'creator_signals'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'deletion_register_kind_check')) ~ 'focus_areas'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'changes_action_check')) !~ 'mapping_review'
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'creator_profile_settings_background_description_check')) ~ '<= 280'
                    and not exists (select 1 from pg_constraint where conname in ('creator_profile_settings_private_for_now', 'creator_background_private_for_now'))
                    and to_regprocedure('public.app_observed_creator_profile(uuid)') is not null and to_regprocedure('public.app_set_focus_areas(jsonb)') is not null
                    and position('pending_p18' in (select prosrc from pg_proc where oid = 'public.app_observed_creator_profile(uuid)'::regprocedure)) > 0
                    and position('signals.' in (select string_agg(prosrc, ' ') from pg_proc where oid in (select to_regprocedure(x) from unnest($FNS) x))) = 0
                    and position('selection_limit' in (select string_agg(prosrc, ' ') from pg_proc where oid in (select to_regprocedure(x) from unnest($FNS) x))) = 0
                    and (select count(*) from unnest($FNS) x where to_regprocedure(x) is not null) = 12
                    and has_function_privilege('authenticated', 'public.app_set_focus_areas(jsonb)', 'EXECUTE')
                    and not has_function_privilege('authenticated', 'taxonomy.load_version(jsonb, text, text)', 'EXECUTE')"
after=$(kept)
if [ "${after%|*}" = "${KEPT_BEFORE%|*}" ] \
   && [ "${after##*|}" = "$(sed 's/,member_preferences=false//; s/,observed_summary_consent=false//' <<<"${KEPT_BEFORE##*|}")" ]; then
  ok "every member, post and other switch is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
finish
