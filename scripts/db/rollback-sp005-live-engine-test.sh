#!/usr/bin/env bash
# Tests the staging rollback of 20270129300000 (SP-PRODUCT-005I live Connection Points engine extension),
# scripts/db/staging-rollback-sp005-live-engine.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005I live engine'
SQL=scripts/db/staging-rollback-sp005-live-engine.sql
PHRASE='REMOVE STAGING SP005 LIVE ENGINE'
V=20270129300000
PRESENT="to_regclass('sim.loyalty_live_shares') is not null and to_regclass('sim.loyalty_live_settings') is not null
         and exists (select 1 from pg_trigger where tgrelid = 'sim.points_ledger'::regclass and tgname = 'points_ledger_live_points')"
NEXT_SQL=scripts/db/staging-rollback-sp005-program-switches.sql
NEXT_LABEL='SP-PRODUCT-005 program switches'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "live_points on" "update ops.feature_switches set enabled = true where feature = 'live_points';" "live_points is on"
refuses_with "a configuration change recorded" "select ops.set_loyalty_live_settings('founder', 'rollback test', '{\"creator_share\": 0.5}');" "the live engine recorded"
refuses_with "a creator side recorded" "alter table sim.loyalty_live_shares disable trigger loyalty_live_shares_append_only;
  insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000a99e0001', 'le-rb@example.test');
  insert into social.posts (id, author_id, body) values ('00000000-0000-4000-8000-0000a99e0002', '00000000-0000-4000-8000-0000a99e0001', 'Rollback test');
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, qualified_at, outcome, reason, config_version, integrity_class)
  values ('00000000-0000-4000-8000-0000a99e0001', '00000000-0000-4000-8000-0000a99e0002', '00000000-0000-4000-8000-0000a99e0002', now(), 'not_awarded', 'not_in_clique',
          (select config_version from sim.loyalty_settings), 'legitimate_high_volume');
  insert into sim.loyalty_live_shares (award_id, viewer_id, post_id, level, level_name, view_points, creator_side, attribution, creator_points,
                                       original_points, withheld_points, viewer_class, settings_version)
  select max(id), '00000000-0000-4000-8000-0000a99e0001', '00000000-0000-4000-8000-0000a99e0002', 1, 'New', 4, 0, 'post', 0, 0, 0, 'actual', 1 from sim.loyalty_awards;" "the live engine recorded"
refuses_with "another function using an object" "create function public.zz_uses_sp005_live_engine() returns integer language sql as \$f\$ select count(*)::integer from sim.loyalty_live_shares \$f\$;" "another function uses an object of 20270129300000"
refuses_with "the guard missing" "drop trigger points_ledger_live_points on sim.points_ledger;" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.reactions),
                                  (select count(*) from sim.loyalty_awards), (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select coalesce(sum(points), 0) from sim.loyalty_ledger), (select count(*) from sim.shadow_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('sim.loyalty_live_shares') is null and to_regclass('sim.loyalty_live_settings') is null
                    and to_regclass('sim.loyalty_live_setting_events') is null
                    and not exists (select 1 from pg_proc where proname like 'loyalty\_live\_%' or proname = 'set_loyalty_live_settings')
                    and not exists (select 1 from pg_trigger where tgrelid = 'sim.points_ledger'::regclass and tgname = 'points_ledger_live_points')
                    and not exists (select 1 from pg_attribute where attrelid = 'sim.loyalty_ledger'::regclass and attname = 'earning_source' and not attisdropped)
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'sim.loyalty_ledger'::regclass and conname = 'loyalty_ledger_component_check')) !~ 'creator_share'
                    and to_regprocedure('sim.loyalty_award(uuid, uuid)') is not null
                    and exists (select 1 from ops.feature_switches where feature = 'live_points')
                    and not has_function_privilege('authenticated', 'sim.loyalty_award(uuid, uuid)', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
same 'sim.loyalty_award(uuid, uuid)' 'sim.loyalty_award(p_member uuid, p_post uuid)' supabase/migrations/20270113000000_loyalty_structure_integrity.sql sim.loyalty_award
same 'sim.loyalty_expire_holds(uuid)' 'sim.loyalty_expire_holds(p_member uuid)' supabase/migrations/20270113000000_loyalty_structure_integrity.sql sim.loyalty_expire_holds
same 'sim.loyalty_reconcile()' 'sim.loyalty_reconcile()' supabase/migrations/20270110000000_clique_loyalty_engine.sql sim.loyalty_reconcile
same 'sim.loyalty_points_activity(uuid, timestamptz, integer)' 'sim.loyalty_points_activity(p_member uuid, p_before timestamptz, p_limit integer)' supabase/migrations/20270110000000_clique_loyalty_engine.sql sim.loyalty_points_activity
if [ "$(q "select obj_description('sim.loyalty_award(uuid, uuid)'::regprocedure, 'pg_proc') !~ '20270129300000' and obj_description('sim.loyalty_expire_holds(uuid)'::regprocedure, 'pg_proc') !~ '20270129300000'")" = t ]; then
  ok "the comments are as before"
else
  bad "a comment still names 20270129300000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, reaction, award, ledger row, shadow entry and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
