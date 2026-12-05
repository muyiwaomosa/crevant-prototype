#!/usr/bin/env bash
# Tests the staging rollback of 20270118000000 (SP-UX-003 UX-01, reading-v3),
# scripts/db/staging-rollback-reading-v3.sql, against a LOCAL Supabase
# database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='reading-v3'
SQL=scripts/db/staging-rollback-reading-v3.sql
PHRASE='REMOVE STAGING READING V3'
V=20270118000000
PRESENT="exists (select 1 from sim.reading_rules where version = 'reading-v3') and to_regprocedure('sim.subtract_intervals(jsonb, jsonb)') is not null"
NEXT_SQL=scripts/db/staging-rollback-creator-post-labels.sql
NEXT_LABEL='the creator post labels'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "the reading version changed" "update sim.reading_settings set rule_version = 'reading-v2', updated_by = 'founder' where id;" "reading version in force was changed"
if [ "$(q "select exists (select 1 from social.posts p join auth.users u on u.id <> p.author_id)")" = t ]; then
  refuses_with "a reading-v3 session" "insert into sim.reading_sessions (member_id, post_id, client_request_id, format, rule_version, required_ms)
                                        select u.id, p.id, gen_random_uuid(), 'text', 'reading-v3', 4000 from social.posts p join auth.users u on u.id <> p.author_id limit 1;" "reading-v3 was used"
else
  echo "(no post here: the reading-v3 use refusal is proven by the session and qualification checks in the SQL only)"
fi
refuses_with "another function using it" "create function public.zz_uses_v3() returns jsonb language sql as \$f\$ select sim.subtract_intervals('[]', '[]') \$f\$;" "another function uses an object of 20270118000000"
QUALS_BEFORE=$(q "select count(*) || '|' || (select count(*) from sim.reading_sessions) || '|' || (select string_agg(version || approved, ',' order by version) from sim.reading_rules where version <> 'reading-v3') from sim.reading_qualifications")
check_then_apply "select not exists (select 1 from sim.reading_rules where version = 'reading-v3')
                    and to_regprocedure('sim.subtract_intervals(jsonb, jsonb)') is null
                    and to_regproc('sim.reading_credited_intervals') is null
                    and not exists (select 1 from pg_attribute where attrelid = 'sim.reading_sessions'::regclass and attname = 'credited' and not attisdropped)
                    and not exists (select 1 from pg_attribute where attrelid = 'sim.reading_rules'::regclass and not attisdropped
                                    and attname in ('min_stretch_ms', 'photo_caption_time', 'one_at_a_time', 'viewport_share', 'scroll_settle_share'))
                    and (select rule_version || '|' || updated_by from sim.reading_settings where id) = 'reading-v1|migration:20270117000000'
                    and position('credited' in (select prosrc from pg_proc where oid = 'sim.reading_session_apply(uuid, uuid, uuid, jsonb, boolean)'::regprocedure)) = 0
                    and position('photo_caption_time' in (select prosrc from pg_proc where oid = 'sim.reading_required_ms(sim.reading_rules, text, text)'::regprocedure)) = 0
                    and position('min_stretch_ms' in (select prosrc from pg_proc where oid = 'public.app_reading_session_start(uuid, uuid)'::regprocedure)) = 0
                    and obj_description('public.app_reading_session_start(uuid, uuid)'::regprocedure, 'pg_proc') like 'SP-MVP-EXT-001 LR-03 (foundations, switch reading_sessions, off)%'
                    and has_function_privilege('authenticated', 'public.app_reading_session_start(uuid, uuid)', 'execute')
                    and not has_function_privilege('anon', 'public.app_reading_session_start(uuid, uuid)', 'execute')
                    and not has_function_privilege('authenticated', 'sim.reading_session_apply(uuid, uuid, uuid, jsonb, boolean)', 'execute')
                    and exists (select 1 from pg_trigger where tgname = 'reading_rules_append_only' and tgenabled = 'O')"
if [ "$(kept)" = "$KEPT_BEFORE" ] \
   && [ "$(q "select count(*) || '|' || (select count(*) from sim.reading_sessions) || '|' || (select string_agg(version || approved, ',' order by version) from sim.reading_rules) from sim.reading_qualifications")" = "$QUALS_BEFORE" ]; then
  ok "every member, post, switch, reading session, qualification and earlier rule version is kept"
else
  bad "rows changed"
fi
finish
