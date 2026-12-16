#!/usr/bin/env bash
# Tests the staging rollback of 20270128300000 (SP-PRODUCT-004 v1.1 3.3: sequenced takes),
# scripts/db/staging-rollback-sp004-take-sequence.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-004 sequenced takes'
SQL=scripts/db/staging-rollback-sp004-take-sequence.sql
PHRASE='REMOVE STAGING SP004 TAKE SEQUENCE'
V=20270128300000
PRESENT="to_regclass('social.take_segments') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp004-creator-styling.sql
NEXT_LABEL='SP-PRODUCT-004 creator styling'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the table" "create function public.zz_uses_sp004_take_segments() returns bigint language sql as \$f\$ select count(*) from social.take_segments \$f\$;" "another function uses an object of 20270128300000"
refuses_with "the switch turned on" "update ops.feature_switches set enabled = true where feature = 'take_sequencing';" "the take_sequencing switch was changed"
refuses_with "the switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('take_sequencing', true, 'test', 'test');" "the take_sequencing switch was changed"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.reactions), (select count(*) from social.media_uploads),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'take_sequencing'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('social.take_segments') is null
                    and to_regprocedure('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)') is null
                    and to_regprocedure('public.app_take_segments(uuid[])') is null
                    and to_regprocedure('public.app_take_segment_videos(uuid[])') is null
                    and to_regprocedure('ops.take_segments_on_delete()') is null
                    and not exists (select 1 from pg_trigger where tgname = 'take_segments_on_delete')
                    and not exists (select 1 from ops.feature_switches where feature = 'take_sequencing')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''take_sequencing'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ '''creator_styling'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''take_sequencing'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''creator_styling'''
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')
                    and has_function_privilege('service_role', 'ops.queue_hidden_media(text, text)', 'execute')
                    and not has_function_privilege('authenticated', 'ops.queue_hidden_media(text, text)', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'public.app_features()' 'public.app_features()' supabase/migrations/20270128200000_sp004_creator_styling.sql app_features
same 'ops.queue_hidden_media(text, text)' 'ops.queue_hidden_media(p_actor text, p_confirm text)' supabase/migrations/20261213000000_video_posts.sql queue_hidden_media
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, take, upload, ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
