#!/usr/bin/env bash
# Tests the staging rollback of 20270129580000 (SP-PRODUCT-005C reaction permanence),
# scripts/db/staging-rollback-sp005-reaction-permanence.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005C reaction permanence'
SQL=scripts/db/staging-rollback-sp005-reaction-permanence.sql
PHRASE='REMOVE STAGING SP005 REACTION PERMANENCE'
V=20270129580000
PRESENT="to_regclass('social.retained_originals') is not null and to_regprocedure('social.reaction_original_state(uuid)') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp005-leaderboard-decisions.sql
NEXT_LABEL='SP-PRODUCT-005D leaderboard decisions'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "reaction_permanence on" "update ops.feature_switches set enabled = true where feature = 'reaction_permanence';" "reaction_permanence is on"
refuses_with "a creator opted in" "insert into social.reaction_persistence_settings (member_id, notice_version) select id, 'permanence-draft-1' from auth.users limit 1;" "a creator opted in"
refuses_with "a retained original" "insert into social.retained_originals (original_post_id, state, released_at) values (gen_random_uuid(), 'released', now());" "retained original"
refuses_with "an acceptance" "insert into social.reaction_permanence_acceptances (member_id, request_id, original_post_id, notice_version) select id, gen_random_uuid(), gen_random_uuid(), 'permanence-draft-1' from auth.users limit 1;" "an acceptance"
refuses_with "another function using an object" "create function public.zz_uses_sp005_permanence() returns integer language sql as \$f\$ select count(*)::integer from social.retained_originals \$f\$;" "another function uses an object of 20270129580000"
refuses_with "the state source missing" "drop function social.reaction_original_state(uuid) cascade;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.reactions),
                                  (select count(*) from social.reaction_settings), (select count(*) from social.likes), (select count(*) from social.media_uploads),
                                  (select count(*) from ops.media_deletions), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('social.retained_originals') is null and to_regclass('social.reaction_permanence') is null
                    and to_regclass('social.reaction_persistence_settings') is null and to_regclass('social.reaction_permanence_acceptances') is null
                    and not exists (select 1 from pg_proc where proname in ('reaction_original_state', 'reaction_permanence_offered', 'reaction_retention_sweep',
                                                                         'retained_original_visible', 'reaction_permanence_on_create', 'reactions_creator_removed',
                                                                         'reaction_permanence_post_changed', 'reaction_permanence_removed', 'reaction_original_override',
                                                                         'reaction_member_originals_override', 'app_reaction_persistence',
                                                                         'app_set_reaction_persistence', 'app_accept_reaction_permanence'))
                    and not exists (select 1 from pg_trigger where tgname in ('reactions_permanence', 'reactions_creator_removed', 'posts_reaction_permanence'))
                    and (select attnotnull from pg_attribute where attrelid = 'social.reactions'::regclass and attname = 'original_creator_id')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'social.reactions'::regclass and conname = 'reactions_original_creator_id_fkey')) ~ 'ON DELETE CASCADE'
                    and has_function_privilege('authenticated', 'public.app_post_reactions(uuid[])', 'execute')
                    and not has_function_privilege('anon', 'public.app_post_reactions(uuid[])', 'execute')
                    and has_function_privilege('authenticated', 'public.app_post_photos(uuid[])', 'execute')
                    and has_function_privilege('authenticated', 'public.app_post_videos(uuid[])', 'execute')
                    and has_function_privilege('service_role', 'public.svc_media_drain_claim(integer)', 'execute')
                    and not has_function_privilege('authenticated', 'public.svc_media_drain_claim(integer)', 'execute')
                    and exists (select 1 from ops.feature_switches where feature = 'reaction_permanence')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ -n "$want" ] && [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'social.reactions_persistent()' 'social.reactions_persistent()' supabase/migrations/20270127100000_pkgc_reactions.sql social.reactions_persistent
same 'public.app_post_reactions(uuid[])' 'public.app_post_reactions(p_posts uuid\[\])' supabase/migrations/20270127100000_pkgc_reactions.sql public.app_post_reactions
same 'public.app_post_videos(uuid[])' 'public.app_post_videos(p_posts uuid\[\])' supabase/migrations/20261213000000_video_posts.sql public.app_post_videos
same 'public.app_post_photos(uuid[])' 'public.app_post_photos(p_posts uuid\[\])' supabase/migrations/20261213000000_video_posts.sql public.app_post_photos
same 'public.svc_media_drain_claim(integer)' 'public.svc_media_drain_claim(p_limit integer default 50)' supabase/migrations/20270128400000_sp004_take_report_evidence.sql public.svc_media_drain_claim
same 'sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer)' 'sim.loyalty_live_attribution(' supabase/migrations/20270129300000_sp005_live_engine.sql sim.loyalty_live_attribution
if [ "$(q "select obj_description('public.app_post_reactions(uuid[])'::regprocedure, 'pg_proc') !~ '20270129580000'
              and obj_description('public.app_post_videos(uuid[])'::regprocedure, 'pg_proc') !~ '20270129580000'
              and obj_description('public.app_post_photos(uuid[])'::regprocedure, 'pg_proc') !~ '20270129580000'
              and obj_description('sim.loyalty_live_attribution(sim.loyalty_live_settings, uuid, uuid, uuid, integer)'::regprocedure, 'pg_proc') !~ '20270129580000'")" = t ]; then
  ok "the comments are as before"
else
  bad "a comment still names 20270129580000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, reaction, setting, like, media record, queued deletion, ledger row and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
