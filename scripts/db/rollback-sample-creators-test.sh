#!/usr/bin/env bash
# Tests the staging rollback of 20270121000000 (SP-ACT-001 R2.2 to R2.4,
# Splitpost-managed sample creators), scripts/db/staging-rollback-sample-creators.sql,
# against a LOCAL Supabase database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Sample creators'
SQL=scripts/db/staging-rollback-sample-creators.sql
PHRASE='REMOVE STAGING SAMPLE CREATORS'
V=20270121000000
PRESENT="to_regclass('ops.managed_accounts') is not null and to_regprocedure('public.app_sample_creators()') is not null"
NEXT_SQL=scripts/db/staging-rollback-required-policy-versions.sql
NEXT_LABEL='the required policy versions'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a recorded action" "insert into ops.sample_actions (action, actor, reason) values ('queue_paused', 'test', 'rollback test');" "recorded actions"
refuses_with "the publishing switch changed" "update ops.sample_publishing set paused = false, updated_by = 'test' where id;" "switch was changed"
# pg_cron where it is installed; otherwise a stand-in cron.job table, rolled back with the rest.
refuses_with "a pg_cron job calling the worker" "do \$d\$ begin
  if to_regclass('cron.job') is null then
    create schema if not exists cron;
    create table cron.job (jobid bigint, jobname text, command text);
    insert into cron.job values (1, 'sample-publishing', 'select ops.publish_due_sample_posts()');
  else
    perform cron.schedule('sample-publishing', '* * * * *', 'select ops.publish_due_sample_posts()');
  end if;
end \$d\$;" "pg_cron job"
refuses_with "another function using it" "create function public.zz_uses_sample() returns boolean language sql as \$f\$ select ops.is_sample(null) \$f\$;" "another function uses an object of 20270121000000"
FOLLOWS_BEFORE=$(q "select count(*) || '|' || (select count(*) from sim.points_ledger) || '|' || (select count(*) from social.clique_members) from social.follows")
check_then_apply "select to_regclass('ops.managed_accounts') is null and to_regclass('ops.sample_post_queue') is null
                    and to_regclass('ops.sample_actions') is null and to_regclass('ops.sample_publish_log') is null
                    and to_regclass('ops.sample_publishing') is null and to_regclass('ops.sample_queue_status') is null
                    and to_regprocedure('public.app_sample_creators()') is null and to_regprocedure('ops.is_sample(uuid)') is null
                    and to_regprocedure('ops.publish_due_sample_posts(integer)') is null
                    and to_regprocedure('social.sample_creator_details(uuid, text)') is null
                    and to_regprocedure('sim.sample_award_guard()') is null
                    and not exists (select 1 from pg_trigger where tgname in ('aa_sample_actor_guard', 'points_ledger_not_sample', 'loyalty_ledger_not_sample'))
                    and (select count(*) from regexp_matches(pg_get_viewdef('social.visible_members'::regclass), 'UNION ALL', 'g')) = 1
                    and (select count(*) from regexp_matches(pg_get_viewdef('social.listed_members'::regclass), 'UNION ALL', 'g')) = 1
                    and position('social.official_account o ON' in pg_get_viewdef('social.visible_members'::regclass)) > 0
                    and exists (select 1 from pg_trigger where tgname = 'points_ledger_not_official')
                    and to_regprocedure('ops.setup_official_account(uuid, text)') is not null
                    and has_function_privilege('authenticated', 'public.app_discover_topics()', 'execute')"
if [ "$(kept)" = "$KEPT_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || (select count(*) from sim.points_ledger) || '|' || (select count(*) from social.clique_members) from social.follows")" = "$FOLLOWS_BEFORE" ]; then
  ok "every member, post, follow, Clique membership, point and switch is kept"
else
  bad "rows changed"
fi
finish
