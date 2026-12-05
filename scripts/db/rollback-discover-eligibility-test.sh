#!/usr/bin/env bash
# Tests the staging rollback of 20270118100000 (SP-UX-003 D7, Discover
# eligibility), scripts/db/staging-rollback-discover-eligibility.sql, against a
# LOCAL Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Discover eligibility'
SQL=scripts/db/staging-rollback-discover-eligibility.sql
PHRASE='REMOVE STAGING DISCOVER ELIGIBILITY'
V=20270118100000
PRESENT="to_regprocedure('public.app_discover_topics()') is not null and to_regprocedure('discover.post_subjects(uuid[])') is not null"
NEXT_SQL=scripts/db/staging-rollback-creator-post-labels.sql
NEXT_LABEL='the creator post labels'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_d7() returns bigint language sql as \$f\$ select count(*) from public.app_discover_topics() \$f\$;" "another function uses an object of 20270118100000"
LABELS_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || facet || node_id || source || review_state, ',' order by id)), '') from intel.post_labels")
TOPICS_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || coalesce(topic, '-'), ',' order by id)), '') from social.posts")
check_then_apply "select to_regprocedure('public.app_discover_topics()') is null
                    and to_regprocedure('public.app_discover_topic_posts(text, integer)') is null
                    and to_regprocedure('public.app_discover_people_cards(text, text, integer)') is null
                    and to_regprocedure('discover.post_subjects(uuid[])') is null
                    and position('ops.feature_on(''goal_discover'')' in (select prosrc from pg_proc where oid = 'discover.creator_subjects(uuid[], bigint)'::regprocedure)) > 0
                    and position('where base.topic is not null or csub.node_id is not null' in (select prosrc from pg_proc where oid = 'discover.rank(uuid, integer, jsonb)'::regprocedure)) > 0
                    and position('s.topic is not null' in (select prosrc from pg_proc where oid = 'public.app_discover_feed(text, integer)'::regprocedure)) > 0
                    and position('s.topic is not null' in (select prosrc from pg_proc where oid = 'public.app_discover_content(text, integer)'::regprocedure)) > 0
                    and position('no_topics' in (select prosrc from pg_proc where oid = 'public.app_discover_empty_reason()'::regprocedure)) > 0
                    and position('Something new to explore' in (select prosrc from pg_proc where oid = 'discover.explain(text, boolean, text, text, boolean)'::regprocedure)) = 0
                    and has_function_privilege('authenticated', 'public.app_discover_feed(text, integer)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_discover_content(text, integer)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_discover_empty_reason()', 'execute')
                    and not has_function_privilege('authenticated', 'discover.creator_subjects(uuid[], bigint)', 'execute')"
if [ "$(kept)" = "$KEPT_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || facet || node_id || source || review_state, ',' order by id)), '') from intel.post_labels")" = "$LABELS_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || coalesce(topic, '-'), ',' order by id)), '') from social.posts")" = "$TOPICS_BEFORE" ]; then
  ok "every member, post, topic, label and switch is kept"
else
  bad "rows changed"
fi
finish
