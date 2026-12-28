#!/usr/bin/env bash
# Tests the staging rollback of 20270131200000 (premium redesign v8: the Reactions rail and Top reactions),
# scripts/db/staging-rollback-v8-reactions.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='v8 reactions reads'
SQL=scripts/db/staging-rollback-v8-reactions.sql
PHRASE='REMOVE STAGING V8 REACTIONS'
V=20270131200000
PRESENT="to_regprocedure('public.app_top_reactions(text, integer)') is not null"
NEXT_SQL=scripts/db/staging-rollback-design-v3.sql
NEXT_LABEL='premium redesign design_v3 switch'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using the eligibility helper" "create function public.zz_uses_v8rx(p uuid) returns boolean language sql security definer as \$f\$ select social.reaction_visible_to(p, p) \$f\$;" "another function uses an object of 20270131200000"
refuses_with "a read missing" "drop function public.app_reactions_feed(timestamptz, uuid, integer);" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.reactions),
                                  (select count(*) from social.likes), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regprocedure('public.app_reactions_feed(timestamptz, uuid, integer)') is null
                    and to_regprocedure('public.app_top_reactions(text, integer)') is null
                    and to_regprocedure('social.reaction_visible_to(uuid, uuid)') is null
                    and to_regprocedure('social.reaction_rank_counted(uuid)') is null
                    and to_regprocedure('social.reaction_media_json(uuid)') is null
                    and to_regprocedure('public.app_post_takes(uuid, timestamptz, uuid)') is not null
                    and to_regprocedure('ops.champions_excluded(uuid)') is not null
                    and exists (select 1 from ops.feature_switches where feature = 'design_v3')"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, reaction, like, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
