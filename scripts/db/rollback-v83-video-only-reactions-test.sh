#!/usr/bin/env bash
# Tests the rollback of 20270131970000 (Splitpost v8.3: reactions are videos),
# scripts/db/staging-rollback-v83-video-only-reactions.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='v8.3 video-only reactions'
SQL=scripts/db/staging-rollback-v83-video-only-reactions.sql
PHRASE='REMOVE V8.3 VIDEO-ONLY REACTIONS 20270131970000'
V=20270131970000
PRESENT="position('reaction_video_required' in pg_get_functiondef('public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure)) > 0"
NEXT_SQL=scripts/db/rollback-v81-reactions-member.sql
NEXT_LABEL='v8.1 reactions member'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function reading the sequenced mark" "create function public.zz_reads_v83_mark() returns text language sql as \$f\$ select current_setting('splitpost.sequenced_take_clips', true) \$f\$;" "another function uses an object of 20270131970000"
refuses_with "another function raising the refusal" "create function public.zz_raises_v83() returns void language plpgsql as \$f\$ begin raise exception 'reaction_video_required'; end \$f\$;" "another function uses an object of 20270131970000"
refuses_with "app_create_reaction not as 20270131970000 wrote it" "create or replace function public.app_create_reaction(p_original uuid, p_body text, p_request_id uuid, p_media uuid default null, p_media_description text default null) returns uuid language sql security definer set search_path = '' as \$f\$ select null::uuid \$f\$;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.reactions),
                                  (select count(*) from social.take_segments), (select count(*) from social.comment_shares), (select count(*) from social.comments),
                                  (select count(*) from social.media_uploads), (select count(*) from social.likes),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.shadow_reaction_links),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select position('reaction_video_required' in pg_get_functiondef('public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure)) = 0
                    and position('reaction_video_required' in pg_get_functiondef('public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)'::regprocedure)) = 0
                    and not exists (select 1 from pg_proc where prosrc ~ '(splitpost\\.sequenced_take_clips|reaction_video_required)')
                    and has_table_privilege('service_role', 'social.reactions', 'INSERT')
                    and has_table_privilege('service_role', 'social.take_segments', 'INSERT')
                    and has_table_privilege('service_role', 'social.comment_shares', 'INSERT')
                    and not has_table_privilege('authenticated', 'social.reactions', 'INSERT')
                    and has_function_privilege('authenticated', 'public.app_create_reaction(uuid, text, uuid, uuid, text)', 'execute')
                    and not has_function_privilege('anon', 'public.app_create_reaction(uuid, text, uuid, uuid, text)', 'execute')
                    and has_function_privilege('authenticated', 'public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)', 'execute')
                    and not has_function_privilege('anon', 'public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)', 'execute')"
# Each restored function: its source exactly as the earlier migration wrote it (comments and grants were never changed).
same_src() { # <signature> <create line prefix> <migration file>
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(awk -v start="$2" 'index($0, start) == 1 {p = 1; n++} p && n {buf = buf $0 "\n"} p && /^\$\$;/ {p = 0; last = buf; buf = ""} END {printf "%s", last}' "$3" | sed '1,/^as \$\$$/d;$d')
  if [ -n "$want" ] && [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then
    ok "$1 is exactly as $(basename "$3" | cut -c1-14) wrote it"
  else
    bad "$1 differs from $(basename "$3" | cut -c1-14)"
  fi
}
M=supabase/migrations
same_src 'public.app_create_reaction(uuid, text, uuid, uuid, text)' 'create or replace function public.app_create_reaction(' $M/20270130500000_sp007_visual_first.sql
same_src 'public.app_create_sequenced_reaction(uuid, text, uuid, jsonb)' 'create function public.app_create_sequenced_reaction(' $M/20270128300000_sp004_take_sequence.sql
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, take, piece, comment share, comment, upload, like, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
