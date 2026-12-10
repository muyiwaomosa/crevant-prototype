#!/usr/bin/env bash
# Tests the staging rollback of 20270126400000 (SP-UX-002 v1.3 — Engagement & Experience Update, S6 feedback
# recognition), scripts/db/staging-rollback-ux13-feedback-recognition.sql, against a LOCAL Supabase database.
# Not yet in scripts/db/rollback-test.sh: the integrator places it in the chain, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='UX13 feedback recognition'
SQL=scripts/db/staging-rollback-ux13-feedback-recognition.sql
PHRASE='REMOVE STAGING UX13 FEEDBACK RECOGNITION'
V=20270126400000
PRESENT="to_regprocedure('public.app_my_feedback_recognition()') is not null and to_regclass('sim.recognition_events') is not null"
NEXT_SQL=scripts/db/staging-rollback-ux13-topics-interests.sql
NEXT_LABEL='the UX13 topics and interests'
. scripts/db/rollback-ext-lib.sh
common_refusals
USER_SQL="insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('00000000-0000-4000-8000-0000d1810099', 'ux13-s6-rollback@example.test', now(), '{}');"
refuses_with "an award recorded" "$USER_SQL insert into sim.recognition_awards (member_id, amount, approved_by, reason) values ('00000000-0000-4000-8000-0000d1810099', 50, '00000000-0000-4000-8000-0000d1810099', 'rollback test');" "those records are kept"
refuses_with "recognition points in the ledger" "$USER_SQL insert into sim.points_ledger (member_id, action, points, redeemable, status, rule_version, source_key) values ('00000000-0000-4000-8000-0000d1810099', 'feedback_recognition', 50, false, 'recognized', 'gam2-v1', 'feedback-recognition:rollback-test');" "those records are kept"
refuses_with "changed caps" "update sim.recognition_settings set monthly_cap = 2, updated_by = 'owner:test' where id;" "those records are kept"
refuses_with "a changed connection score" "create or replace function sim.connection_score(p_member uuid) returns bigint language sql stable security definer set search_path = '' as \$f\$ select 0::bigint \$f\$;" "expected objects are missing"
refuses_with "another function using it" "create function public.zz_uses_recognition() returns jsonb language sql as \$f\$ select public.app_my_feedback_recognition() \$f\$;" "another function uses an object of 20270126400000"
CONSTRAINT_BEFORE=$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'sim.point_rules'::regclass and conname = 'point_rules_action_check'")
RULES_BEFORE=$(q "select count(*) || '|' || md5(string_agg(version || action || points || redeemable || coalesce(daily_cap::text, '-'), ',' order by version, action)) from sim.point_rules where action <> 'feedback_recognition'")
SCORE_FN="select md5(prosrc) || '|' || pg_get_userbyid(proowner) || '|' || coalesce(proacl::text, '-') || '|' || coalesce(obj_description(oid, 'pg_proc'), '-') || '|' || prosecdef || '|' || coalesce(proconfig::text, '-') from pg_proc where oid = 'sim.connection_score(uuid)'::regprocedure"
SCORE_BEFORE=$(q "$SCORE_FN")
LEDGER_BEFORE=$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || action || points, ',' order by id)), '') from sim.points_ledger")
check_then_apply "select to_regprocedure('public.app_founder_feedback_recognise(uuid, text)') is null
                    and to_regprocedure('public.app_founder_feedback_recognition_reverse(uuid, text)') is null
                    and to_regprocedure('public.app_my_feedback_recognition()') is null
                    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'sim' and p.proname like 'feedback\\_recognition\\_%')
                    and to_regclass('sim.recognition_settings') is null and to_regclass('sim.recognition_events') is null
                    and to_regclass('sim.recognition_awards') is not null
                    and not exists (select 1 from sim.point_rules where action = 'feedback_recognition')
                    and exists (select 1 from ops.feature_switches where feature = 'feedback_recognition')"
after=$(kept)
if [ "$after" = "$KEPT_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || md5(string_agg(version || action || points || redeemable || coalesce(daily_cap::text, '-'), ',' order by version, action)) from sim.point_rules")" = "$RULES_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || coalesce(md5(string_agg(id::text || action || points, ',' order by id)), '') from sim.points_ledger")" = "$LEDGER_BEFORE" ]; then
  ok "every member, post, switch, other point rule and ledger entry is kept"
else
  bad "rows changed: $KEPT_BEFORE then $after"
fi
want=$(sed -E "s/, 'feedback_recognition'::text//" <<<"$CONSTRAINT_BEFORE")
got=$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'sim.point_rules'::regclass and conname = 'point_rules_action_check'")
if [ "$got" = "$want" ]; then ok "the point action list is restored, every other name kept in order"; else bad "the point action list is $got, expected $want"; fi
# sim.connection_score as 20270117000000 left it: the same owner, grants, comment and settings, the original source.
want_score=$(sed -E "s/^3ffb9868194d53ca5d3dc83192a435ba\|/028c2c046c484366488a1a224ea272bc|/" <<<"$SCORE_BEFORE")
got_score=$(q "$SCORE_FN")
if [ "$want_score" != "$SCORE_BEFORE" ] && [ "$got_score" = "$want_score" ] \
   && [ "$(q "select position('feedback_recognition' in prosrc) from pg_proc where oid = 'sim.connection_score(uuid)'::regprocedure")" = "0" ]; then
  ok "sim.connection_score is restored exactly as 20270117000000 (source, owner, grants, comment)"
else
  bad "sim.connection_score is $got_score (before: $SCORE_BEFORE), expected $want_score"
fi
finish
