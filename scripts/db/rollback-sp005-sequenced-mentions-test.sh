#!/usr/bin/env bash
# Tests the staging rollback of 20270129800000 (SP-PRODUCT-005 B3.5: @mentions in the lines of text of sequenced
# reactions), scripts/db/staging-rollback-sp005-sequenced-mentions.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005 sequenced mentions'
SQL=scripts/db/staging-rollback-sp005-sequenced-mentions.sql
PHRASE='REMOVE STAGING SP005 SEQUENCED MENTIONS'
V=20270129800000
PRESENT="to_regprocedure('ops.mention_text(text, uuid, text)') is not null"
# The next older rollback: SP-PRODUCT-005A's invitation waves (20270129700000).
NEXT_SQL=scripts/db/staging-rollback-sp005-waitlist-waves.sql
NEXT_LABEL='SP-PRODUCT-005A waitlist waves'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the switch" "create function public.zz_uses_sp005_seqm() returns boolean language sql as \$f\$ select ops.feature_on('sequenced_mentions') \$f\$;" "another function uses an object of 20270129800000"
refuses_with "another function using the mention text" "create function public.zz_uses_sp005_text() returns text language sql as \$f\$ select ops.mention_text('post', null, 'x') \$f\$;" "another function uses an object of 20270129800000"
refuses_with "the switch turned on and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('sequenced_mentions', true, 'test', 'test');" "the sequenced_mentions switch was changed"
refuses_with "the take_segments trigger missing" "drop trigger mentions_record on social.take_segments;" "expected objects are missing"
refuses_with "recording without the mention text" "create or replace function ops.record_mentions(p_kind text, p_item uuid, p_author uuid, p_body text) returns void language plpgsql as \$f\$ begin null; end \$f\$;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.comments),
                                  (select count(*) from social.reactions), (select count(*) from social.take_segments), (select count(*) from social.mentions),
                                  (select count(*) from ops.policy_acceptances), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'sequenced_mentions'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select not exists (select 1 from ops.feature_switches where feature = 'sequenced_mentions')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ '''sequenced_mentions'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ '''activity_feed'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) !~ '''sequenced_mentions'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''activity_feed'''
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ '''founder_intelligence'''
                    and pg_get_functiondef('public.app_features()'::regprocedure) ~ '''founder_intelligence'''
                    and (select count(*) from ops.feature_switches where feature in ('live_points', 'reaction_permanence', 'split_journey', 'champions_periods', 'guide_v2', 'founder_intelligence')) = 6
                    and to_regprocedure('ops.mention_text(text, uuid, text)') is null
                    and to_regprocedure('ops.mentions_from_take_segment()') is null
                    and not exists (select 1 from pg_trigger where tgrelid = 'social.take_segments'::regclass and tgname = 'mentions_record')
                    and (select count(*) from pg_trigger where tgname = 'mentions_record' and tgrelid in ('social.posts'::regclass, 'social.comments'::regclass)) = 2
                    and to_regprocedure('ops.record_mentions(text, uuid, uuid, text)') is not null
                    and not has_function_privilege('authenticated', 'ops.record_mentions(text, uuid, uuid, text)', 'execute')
                    and to_regprocedure('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)') is not null
                    and has_function_privilege('authenticated', 'public.app_features()', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'ops.record_mentions(text, uuid, uuid, text)' 'ops.record_mentions' supabase/migrations/20270128900000_sp004_mention_recipient_acceptance.sql ops.record_mentions
same 'public.app_features()' 'public.app_features()' supabase/migrations/20270129200000_sp005_program_switches.sql app_features
want_comment=$(sed -n "s/^comment on function ops.record_mentions(text, uuid, uuid, text) is '\(.*\)';$/\1/p" supabase/migrations/20270128900000_sp004_mention_recipient_acceptance.sql | sed "s/''/'/g")
if [ "$(q "select obj_description('ops.record_mentions(text, uuid, uuid, text)'::regprocedure, 'pg_proc')")" = "$want_comment" ]; then
  ok "the ops.record_mentions comment is as 20270128900000 wrote it"
else
  bad "the ops.record_mentions comment differs from 20270128900000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, comment, reaction, piece, mention row, acceptance, ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
