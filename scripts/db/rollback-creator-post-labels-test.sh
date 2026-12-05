#!/usr/bin/env bash
# Tests the staging rollback of 20270117000000 (Wave 2 creator post labels and
# the D4 flag reconciliation), scripts/db/staging-rollback-creator-post-labels.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh,
# newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='creator post labels'
SQL=scripts/db/staging-rollback-creator-post-labels.sql
PHRASE='REMOVE STAGING CREATOR POST LABELS'
V=20270117000000
PRESENT="to_regclass('intel.creator_label_events') is not null and to_regprocedure('public.app_set_post_labels(uuid, text, text[], text)') is not null"
NEXT_SQL=scripts/db/staging-rollback-loyalty-legacy-handover.sql
NEXT_LABEL='the loyalty legacy handover'
. scripts/db/rollback-ext-lib.sh
common_refusals
# A creator's labels: a post by any member, with a subject label and its event.
SETUP_LABEL="insert into intel.post_labels (post_id, content_hash, facet, node_id, evidence, source, review_state, taxonomy_version)
             select p.id, repeat('a', 64), 'interest', 'int.test', 'explicit', 'creator', 'accepted', 'rb-test' from social.posts p limit 1;"
SETUP_EVENT="insert into intel.creator_label_events (post_id, author_id, subject, taxonomy_version)
             select p.id, p.author_id, 'int.test', 'rb-test' from social.posts p limit 1;"
if [ "$(q "select exists (select 1 from social.posts)")" = t ]; then
  refuses_with "a creator subject label" "$SETUP_LABEL" "creator post labels are recorded"
  refuses_with "a creator label event" "$SETUP_EVENT" "creator post labels are recorded"
else
  echo "(no post here: the label refusals are proven by the event and label checks in the SQL only)"
fi
refuses_with "the reading version changed" "update sim.reading_settings set rule_version = 'reading-v0', updated_by = 'founder' where id;" "reading version in force was changed"
refuses_with "loyalty-eb2-a put in force" "select ops.set_loyalty_config('loyalty-eb2-a', 'founder', 'rollback test');" "loyalty-eb2-a was put in force"
refuses_with "loyalty-eb2-a put in force and back" "select ops.set_loyalty_config('loyalty-eb2-a', 'founder', 'rollback test'); select ops.set_loyalty_config('loyalty-v0', 'founder', 'rollback test');" "loyalty-eb2-a was put in force"
refuses_with "another function using it" "create function public.zz_uses_labels() returns boolean language sql as \$f\$ select taxonomy.selectable_subject(1, 'int.x') \$f\$;" "another function uses an object of 20270117000000"
LABELS_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || facet || node_id || source || review_state, ',' order by id)), '') from intel.post_labels")
TOPICS_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || coalesce(topic, '-'), ',' order by id)), '') from social.posts")
LOYALTY_BEFORE=$(q "select (select string_agg(version || approved, ',' order by version) from sim.loyalty_configs where version <> 'loyalty-eb2-a') || '|' || (select config_version from sim.loyalty_settings where id) || '|' || (select count(*) from sim.loyalty_control_events) || '|' || (select string_agg(version || role, ',' order by role) from sim.loyalty_config_roles)")
check_then_apply "select to_regclass('intel.creator_label_events') is null
                    and to_regprocedure('public.app_set_post_labels(uuid, text, text[], text)') is null
                    and to_regprocedure('public.app_post_label_options()') is null
                    and to_regprocedure('public.app_post_creator_labels(uuid)') is null
                    and to_regprocedure('discover.creator_subjects(uuid[], bigint)') is null
                    and to_regprocedure('taxonomy.selectable_subject(bigint, text)') is null
                    and to_regprocedure('intel.creator_labels_json(uuid)') is null
                    and position('creator' in (select prosrc from pg_proc where oid = 'discover.post_labels(uuid[], bigint)'::regprocedure)) = 0
                    and position('join social.topics tp on tp.slug = s.topic' in (select prosrc from pg_proc where oid = 'discover.rank(uuid, integer, jsonb)'::regprocedure)) > 0
                    and position('csub' in (select prosrc from pg_proc where oid = 'discover.rank(uuid, integer, jsonb)'::regprocedure)) = 0
                    and position('join social.topics tp on tp.slug = s.topic' in (select prosrc from pg_proc where oid = 'public.app_discover_for_you(integer)'::regprocedure)) > 0
                    and position('creator_label_events' in (select prosrc from pg_proc where oid = 'intel.posts_deleted()'::regprocedure)) = 0
                    and pg_get_constraintdef((select oid from pg_constraint where conname = 'post_labels_facet_check' and conrelid = 'intel.post_labels'::regclass)) !~ 'interest'
                    and obj_description('discover.rank(uuid, integer, jsonb)'::regprocedure, 'pg_proc') like 'The intentional Discover ranking (FR-01 proposal, 16-DISCOVER-RANKING.md): relevance%'
                    and has_function_privilege('authenticated', 'public.app_discover_for_you(integer)', 'execute')
                    and not has_function_privilege('authenticated', 'discover.rank(uuid, integer, jsonb)', 'execute')
                    and (select rule_version || '|' || updated_by from sim.reading_settings where id) = 'reading-v0|migration'
                    and not exists (select 1 from sim.reading_rules where version = 'reading-v1')
                    and exists (select 1 from sim.reading_rules where version = 'reading-v0' and not approved)
                    and not exists (select 1 from sim.loyalty_configs where version = 'loyalty-eb2-a')
                    and exists (select 1 from sim.loyalty_configs where version = 'loyalty-eb2' and not approved)
                    and exists (select 1 from pg_trigger where tgname = 'reading_rules_append_only' and tgenabled = 'O')
                    and exists (select 1 from pg_trigger where tgname = 'loyalty_configs_append_only' and tgenabled = 'O')
                    and to_regprocedure('sim.loyalty_confirmed_points(uuid)') is null
                    and to_regclass('sim.settlement_entries') is null and to_regclass('sim.settlement_periods') is null
                    and to_regclass('sim.settlement_reversals') is null
                    and to_regprocedure('public.app_founder_settlements()') is null
                    and to_regprocedure('sim.close_month_consolidated(date, text)') is null
                    and to_regprocedure('sim.referral_award(uuid, text, text, uuid)') is null
                    and not exists (select 1 from sim.reading_rules where version = 'reading-v2')
                    and position('legacy_content_retired' in (select prosrc from pg_proc where oid = 'sim.capture()'::regprocedure)) = 0
                    and position('legacy_content_retired' in (select prosrc from pg_proc where oid = 'public.app_founder_close_month(date)'::regprocedure)) = 0
                    and position('legacy_content_retired' in (select prosrc from pg_proc where oid = 'sim.released(uuid, text)'::regprocedure)) = 0
                    and position('legacy_content_retired' in (select prosrc from pg_proc where oid = 'sim.reading_rules_current()'::regprocedure)) = 0
                    and position('rewards_consolidated' in (select prosrc from pg_proc where oid = 'public.app_features()'::regprocedure)) = 0
                    and position('consolidated_points' in (select prosrc from pg_proc where oid = 'public.app_points_balance()'::regprocedure)) = 0
                    and position('referral_award' in (select prosrc from pg_proc where oid = 'sim.award_core(uuid, text, text, uuid, uuid)'::regprocedure)) = 0
                    and to_regprocedure('sim.loyalty_block_backed(uuid, uuid, timestamptz, text)') is null
                    and position('loyalty' in (select prosrc from pg_proc where oid = 'sim.connection_score(uuid)'::regprocedure)) = 0
                    and position('legacy_content_retired' in (select prosrc from pg_proc where oid = 'sim.loyalty_post_hidden()'::regprocedure)) = 0
                    and position('legacy_content_retired' in (select prosrc from pg_proc where oid = 'public.app_mod_hide(uuid, text)'::regprocedure)) = 0
                    and position('legacy_content_retired' in (select prosrc from pg_proc where oid = 'sim.loyalty_safety_exempt(sim.loyalty_configs, uuid, uuid, timestamptz, text, timestamptz)'::regprocedure)) = 0"
LOYALTY_AFTER=$(q "select (select string_agg(version || approved, ',' order by version) from sim.loyalty_configs) || '|' || (select config_version from sim.loyalty_settings where id) || '|' || (select count(*) from sim.loyalty_control_events) || '|' || (select string_agg(version || role, ',' order by role) from sim.loyalty_config_roles)")
if [ "$(kept)" = "$KEPT_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || facet || node_id || source || review_state, ',' order by id)), '') from intel.post_labels")" = "$LABELS_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || coalesce(topic, '-'), ',' order by id)), '') from social.posts")" = "$TOPICS_BEFORE" ] \
   && [ "$LOYALTY_AFTER" = "$LOYALTY_BEFORE" ]; then
  ok "every member, post, topic, label, switch and loyalty record is kept"
else
  bad "rows changed"
fi
finish
