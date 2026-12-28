#!/usr/bin/env bash
# Tests the rollback of 20270131700000 (Splitpost v8.1: Community Champions for member Production),
# scripts/db/rollback-v81-champions-member.sql, against a LOCAL Supabase database with the whole chain (case B: every
# held Champions migration is recorded, so 20270131700000 changed only sim.champions_board, and the rollback restores it
# as 20270131400000 wrote it). Called by scripts/db/rollback-test.sh, newest first. Case A (member Production's set) was
# tested by hand (see the script).
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='v8.1 champions member'
SQL=scripts/db/rollback-v81-champions-member.sql
PHRASE='REMOVE V8.1 CHAMPIONS 20270131700000'
V=20270131700000
PRESENT="position('and ops.adult_attested(t.member_id)' in (select prosrc from pg_proc where oid = 'sim.champions_board(uuid, text)'::regprocedure)) > 0"
NEXT_SQL=scripts/db/staging-rollback-v81-post-extras.sql
NEXT_LABEL='v8.1 post extras'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "community_champions on" "update ops.feature_switches set enabled = true where feature = 'community_champions';" "community_champions is on"
refuses_with "only some held Champions migrations recorded" "delete from supabase_migrations.schema_migrations where version = '20270129400000';" "of the five held Champions migrations"
refuses_with "the board not the one 20270131700000 wrote" "$(sed -n '226,273p' supabase/migrations/20270131400000_v8_champions_avatars.sql)" "is not the one 20270131700000 wrote"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.champion_preferences), (select count(*) from sim.champions_totals),
                                  (select count(*) from ops.champions_privacy_versions), (select count(*) from sim.points_ledger),
                                  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like '%champions%'),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
board() { q "select md5(p.prosrc || coalesce(array_to_string(p.proacl, ','), '') || coalesce(obj_description(p.oid, 'pg_proc'), '')) from pg_proc p where p.oid = 'sim.champions_board(uuid, text)'::regprocedure"; }
OTHERS_BEFORE=$(others)
# The board as 20270131400000 wrote it, read from a throwaway transaction.
BOARD_14=$(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 <<SQL
begin;
$(sed -n '226,273p' supabase/migrations/20270131400000_v8_champions_avatars.sql)
select md5(p.prosrc || coalesce(array_to_string(p.proacl, ','), '') || coalesce(obj_description(p.oid, 'pg_proc'), '')) from pg_proc p where p.oid = 'sim.champions_board(uuid, text)'::regprocedure;
rollback;
SQL
)
check_then_apply "select position('ops.adult_attested' in (select prosrc from pg_proc where oid = 'sim.champions_board(uuid, text)'::regprocedure)) = 0
                    and to_regclass('social.champion_preferences') is not null and to_regprocedure('public.app_champions(text)') is not null"
if [ -n "$BOARD_14" ] && [ "$(board)" = "$BOARD_14" ]; then ok "sim.champions_board is exactly 20270131400000's again (source, privileges, comment)"; else bad "sim.champions_board was not restored"; fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, Champions choice, total, approved privacy version, ledger row, Champions function and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
