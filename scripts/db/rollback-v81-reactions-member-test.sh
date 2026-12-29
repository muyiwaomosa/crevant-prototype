#!/usr/bin/env bash
# Tests the rollback of 20270131800000 (Splitpost v8.1: the Reactions rail and Top reactions for member Production),
# scripts/db/rollback-v81-reactions-member.sql, against a LOCAL Supabase database with the whole chain (case B: the held
# 20270131200000 is recorded, so 20270131800000 changed nothing and only its record goes). Called by
# scripts/db/rollback-test.sh, newest first. Case A (member Production's set) was tested by hand (see the script).
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='v8.1 reactions member'
SQL=scripts/db/rollback-v81-reactions-member.sql
PHRASE='REMOVE V8.1 REACTIONS 20270131800000'
V=20270131800000
PRESENT="to_regprocedure('public.app_top_reactions(text, integer)') is not null"
NEXT_SQL=scripts/db/rollback-v81-champions-member.sql
NEXT_LABEL='v8.1 Champions member'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a reactions function missing" "drop function public.app_top_reactions(text, integer);" "expected objects are missing"
FNS="'public.app_top_reactions(text, integer)'::regprocedure, 'public.app_reactions_feed(timestamptz, uuid, integer)'::regprocedure,
     'social.reaction_media_json(uuid)'::regprocedure, 'social.reaction_rank_counted(uuid)'::regprocedure, 'social.reaction_visible_to(uuid, uuid)'::regprocedure"
fns() { q "select string_agg(md5(p.prosrc || coalesce(array_to_string(p.proacl, ','), '') || coalesce(obj_description(p.oid, 'pg_proc'), '')), ',' order by p.oid::regprocedure::text)
            from pg_proc p where p.oid in ($FNS)"; }
FNS_BEFORE=$(fns)
check_then_apply "select count(*) = 5 from pg_proc where oid in ($FNS)"
if [ "$(fns)" = "$FNS_BEFORE" ]; then ok "the five functions stay exactly as 20270131200000 wrote them (source, privileges, comment)"; else bad "a reactions function changed"; fi
finish
