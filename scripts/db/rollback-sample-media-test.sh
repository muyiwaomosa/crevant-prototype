#!/usr/bin/env bash
# Tests the staging rollback of 20270125000000 (sample creator media),
# scripts/db/staging-rollback-sample-media.sql, against a LOCAL Supabase
# database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Sample media'
SQL=scripts/db/staging-rollback-sample-media.sql
PHRASE='REMOVE STAGING SAMPLE MEDIA'
V=20270125000000
PRESENT="to_regprocedure('ops.sample_media_apply(text, jsonb, text)') is not null and to_regclass('ops.sample_identity_media') is not null"
NEXT_SQL=scripts/db/staging-rollback-referral-auto-confirm.sql
NEXT_LABEL='the referral auto confirmation'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a format set" "insert into ops.sample_actions (action, actor, reason, detail) values ('formats_set', 'test', 'rollback test', '{}');" "those records are kept"
refuses_with "a staged picture" "insert into ops.managed_accounts (user_id, kind, topic, display_label, created_by) select id, 'sample_creator', 'int.food', 'Rollback test', 'test' from public.profiles limit 1 on conflict do nothing;
  insert into ops.sample_identity_media (user_id, kind, path) select m.user_id, 'avatar', m.user_id || '/' || gen_random_uuid() || '.jpg' from ops.managed_accounts m limit 1;" "those records are kept"
refuses_with "another function using it" "create function public.zz_uses_sample_media() returns void language sql as \$f\$ select ops.sample_media_status() \$f\$;" "another function uses an object of 20270125000000"
ACTIONS_BEFORE=$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.sample_actions'::regclass and conname = 'sample_actions_action_check'")
check_then_apply "select to_regclass('ops.sample_identity_media') is null
                    and to_regprocedure('ops.sample_media_apply(text, jsonb, text)') is null
                    and to_regprocedure('ops.sample_set_formats(text, jsonb, text)') is null
                    and to_regprocedure('public.svc_sample_photo_begin(text)') is null
                    and to_regprocedure('public.svc_sample_identity_begin(text, text)') is null
                    and to_regprocedure('ops.sample_media_status()') is null
                    and not exists (select 1 from information_schema.columns where table_schema = 'ops' and table_name = 'sample_post_queue'
                                    and column_name in ('format', 'upload_id', 'media_sha256', 'media_description', 'media_approved_at'))
                    and position('image_missing' in (select prosrc from pg_proc where oid = 'ops.publish_due_sample_posts(integer)'::regprocedure)) = 0
                    and position('format' in (select prosrc from pg_proc where oid = 'ops.sample_publish_one(ops.sample_post_queue)'::regprocedure)) = 0
                    and position('sample_identity_media' in (select prosrc from pg_proc where oid = 'public.svc_media_drain_claim(integer)'::regprocedure)) = 0
                    and has_function_privilege('service_role', 'public.svc_media_drain_claim(integer)', 'execute')
                    and to_regprocedure('ops.sample_publish_one(ops.sample_post_queue)') is not null"
after=$(kept)
if [ "$after" = "$KEPT_BEFORE" ]; then ok "every member, post and switch is kept"; else bad "rows changed: $KEPT_BEFORE then $after"; fi
want=$(sed "s/, 'formats_set'::text, 'media_applied'::text, 'schedule_moved'::text//" <<<"$ACTIONS_BEFORE")
got=$(q "select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'ops.sample_actions'::regclass and conname = 'sample_actions_action_check'")
if [ "$got" = "$want" ]; then ok "the sample action list is restored"; else bad "the action list is $got, expected $want"; fi
finish
