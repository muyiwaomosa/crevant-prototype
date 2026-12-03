#!/usr/bin/env bash
# Tests the staging rollback of 20270115000000 (the audience follow source
# suppression), scripts/db/staging-rollback-audience-source-privacy.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh,
# newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='audience source privacy'
SQL=scripts/db/staging-rollback-audience-source-privacy.sql
PHRASE='REMOVE STAGING AUDIENCE SOURCE PRIVACY'
V=20270115000000
PRESENT="to_regclass('ops.privacy_thresholds') is not null and pg_get_function_result('public.app_my_audience()'::regprocedure) ~ 'follow_source_minimum'"
NEXT_SQL=scripts/db/staging-rollback-classification-fail-closed.sql
NEXT_LABEL='the classification fail-closed gate'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a changed minimum" "update ops.privacy_thresholds set value = 7 where name = 'follow_source_minimum';" "privacy thresholds were changed"
refuses_with "an approved minimum" "update ops.privacy_thresholds set status = 'approved' where name = 'follow_source_minimum';" "privacy thresholds were changed"
refuses_with "another threshold row" "insert into ops.privacy_thresholds (name, value, status, reason) values ('other_minimum', 5, 'provisional', 'test');" "privacy thresholds were changed"
refuses_with "another function using it" "create function public.zz_uses_threshold() returns int language sql as \$f\$ select ops.follow_source_minimum() \$f\$;" "another function uses the privacy thresholds"
EVENTS_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || coalesce(source, '-'), ',' order by id)), '') from social.follow_events")
FOLLOWS_BEFORE=$(q "select count(*) from social.follows")
check_then_apply "select to_regclass('ops.privacy_thresholds') is null
                    and to_regprocedure('ops.follow_source_minimum()') is null
                    and pg_get_function_result('public.app_my_audience()'::regprocedure) !~ 'follow_source_minimum'
                    and position('v_min' in (select prosrc from pg_proc where oid = 'public.app_my_audience()'::regprocedure)) = 0
                    and position('jsonb_object_agg(x.src, x.n)' in (select prosrc from pg_proc where oid = 'public.app_my_audience()'::regprocedure)) > 0
                    and obj_description('public.app_my_audience()'::regprocedure, 'pg_proc') like 'The member''s own audience as a creator: stage counts, follower growth, follow sources (28 days), non-binding%'
                    and has_function_privilege('authenticated', 'public.app_my_audience()', 'execute')
                    and not has_function_privilege('anon', 'public.app_my_audience()', 'execute')
                    and (select prosecdef from pg_proc where oid = 'public.app_my_audience()'::regprocedure)"
if [ "$(kept)" = "$KEPT_BEFORE" ] && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || coalesce(source, '-'), ',' order by id)), '') from social.follow_events")" = "$EVENTS_BEFORE" ] \
   && [ "$(q "select count(*) from social.follows")" = "$FOLLOWS_BEFORE" ]; then
  ok "every member, post, switch, follow and follow event is kept"
else
  bad "rows changed"
fi
finish
