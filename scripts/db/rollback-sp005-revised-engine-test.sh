#!/usr/bin/env bash
# Tests the staging rollback of 20270130000000 (SP-PRODUCT-005I revised Connection Points engine),
# scripts/db/staging-rollback-sp005-revised-engine.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='SP-PRODUCT-005I revised engine'
SQL=scripts/db/staging-rollback-sp005-revised-engine.sql
PHRASE='REMOVE STAGING SP005 REVISED ENGINE'
V=20270130000000
PRESENT="to_regclass('sim.loyalty_cp_awards') is not null and to_regclass('sim.loyalty_cp_settings') is not null
         and to_regprocedure('public.app_my_qualification()') is not null"
NEXT_SQL=scripts/db/staging-rollback-sp005-sequenced-mentions.sql
NEXT_LABEL='SP-PRODUCT-005 sequenced mentions'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "live_points on" "update ops.feature_switches set enabled = true where feature = 'live_points';" "live_points is on"
refuses_with "a configuration change recorded" "select ops.set_loyalty_cp_settings('founder', 'rollback test', '{\"base_points\": 2}');" "the revised engine recorded"
refuses_with "a review alert recorded" "insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000a95e0001', 'rv-rb@example.test');
  insert into sim.loyalty_cp_alerts (kind, day, account_id, engagements, threshold, settings_version)
  values ('viewer_daily', current_date, '00000000-0000-4000-8000-0000a95e0001', 41, 40, 1);" "the revised engine recorded"
refuses_with "a closed cluster flag recorded" "insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000a95e0002', 'rv-rb2@example.test');
  insert into sim.loyalty_cp_cluster_flags (account_id, flagged_at, evidence, settings_version)
  values ('00000000-0000-4000-8000-0000a95e0002', now(), '{}', 1);" "the revised engine recorded"
refuses_with "a fractional amount" "alter table sim.loyalty_awards disable trigger loyalty_awards_append_only;
  insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000a95e0003', 'rv-rb3@example.test');
  insert into social.posts (id, author_id, body) values ('00000000-0000-4000-8000-0000a95e0004', '00000000-0000-4000-8000-0000a95e0003', 'Rollback test');
  insert into sim.loyalty_awards (member_id, canonical_post_id, post_id, qualified_at, outcome, reason, base_points, config_version, integrity_class)
  values ('00000000-0000-4000-8000-0000a95e0003', '00000000-0000-4000-8000-0000a95e0004', '00000000-0000-4000-8000-0000a95e0004', now(), 'issued', null, 1.5,
          (select config_version from sim.loyalty_settings), 'legitimate_high_volume');" "the revised engine recorded"
refuses_with "another function using an object" "create function public.zz_uses_sp005_revised_engine() returns integer language sql as \$f\$ select count(*)::integer from sim.loyalty_cp_awards \$f\$;" "another function uses an object of 20270130000000"
refuses_with "the member view missing" "drop function public.app_my_qualification();" "expected objects are missing"
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts), (select count(*) from social.reactions),
                                  (select count(*) from sim.loyalty_awards), (select coalesce(sum(base_points), 0) from sim.loyalty_awards),
                                  (select count(*) from sim.points_ledger), (select count(*) from sim.loyalty_ledger),
                                  (select coalesce(sum(points), 0) from sim.loyalty_ledger), (select count(*) from sim.shadow_ledger),
                                  (select count(*) from sim.loyalty_live_shares),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('sim.loyalty_cp_awards') is null and to_regclass('sim.loyalty_cp_settings') is null
                    and to_regclass('sim.loyalty_cp_setting_events') is null and to_regclass('sim.loyalty_cp_cluster_flags') is null
                    and to_regclass('sim.loyalty_cp_alerts') is null and to_regclass('sim.loyalty_awards_member_time') is null
                    and pg_get_function_result('sim.champions_counted_entries(timestamptz)'::regprocedure) ~ 'points bigint'
                    and not exists (select 1 from pg_proc where proname like 'loyalty\_cp\_%' or proname in ('set_loyalty_cp_settings', 'clear_loyalty_cp_cluster_flag', 'app_my_connections', 'app_my_qualification'))
                    and (select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'sim.loyalty_ledger'::regclass and attname = 'points') = 'integer'
                    and (select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'sim.loyalty_awards'::regclass and attname = 'base_points') = 'integer'
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'sim.loyalty_ledger'::regclass and conname = 'loyalty_ledger_component_check')) !~ 'supporter'
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'sim.loyalty_ledger'::regclass and conname = 'loyalty_ledger_shape')) !~ 'numeric'
                    and exists (select 1 from pg_attribute where attrelid = 'sim.loyalty_ledger'::regclass and attname = 'earning_source' and not attisdropped)
                    and to_regclass('sim.loyalty_live_shares') is not null and exists (select 1 from ops.feature_switches where feature = 'live_points')
                    and not has_function_privilege('authenticated', 'sim.loyalty_points(uuid)', 'execute')
                    and not has_function_privilege('authenticated', 'sim.split_journey_entries(uuid)', 'execute')"
same() { # restored function source = the migration that last wrote it
  local got want
  got=$(q "select prosrc from pg_proc where oid = '$1'::regprocedure")
  want=$(sed -n "/^create\( or replace\)\? function $2/,/^\\\$\\\$;/p" "$3" | sed '1,/^as \$\$$/d;$d')
  if [ "$(printf '%s' "$got" | sed '/^$/d')" = "$(printf '%s' "$want" | sed '/^$/d')" ]; then ok "$4 is exactly as $(basename "$3" | cut -d_ -f1) wrote it"; else bad "$4 differs from $(basename "$3")"; fi
}
LIVE=supabase/migrations/20270129300000_sp005_live_engine.sql
SJ=supabase/migrations/20270129400000_sp005_split_journey.sql
ENG=supabase/migrations/20270110000000_clique_loyalty_engine.sql
same 'sim.loyalty_award(uuid, uuid)' 'sim.loyalty_award(p_member uuid, p_post uuid)' $LIVE sim.loyalty_award
same 'sim.loyalty_expire_holds(uuid)' 'sim.loyalty_expire_holds(p_member uuid)' $LIVE sim.loyalty_expire_holds
same 'sim.loyalty_reconcile()' 'sim.loyalty_reconcile()' $LIVE sim.loyalty_reconcile
same 'sim.loyalty_points_activity(uuid, timestamptz, integer)' 'sim.loyalty_points_activity(p_member uuid, p_before timestamptz, p_limit integer)' $LIVE sim.loyalty_points_activity
same 'sim.loyalty_points(uuid)' 'sim.loyalty_points(p_member uuid' $ENG sim.loyalty_points
same 'sim.loyalty_points_balance(uuid)' 'sim.loyalty_points_balance(p_member uuid)' $ENG sim.loyalty_points_balance
same 'sim.split_journey_entries(uuid)' 'sim.split_journey_entries(p_member uuid)' $SJ sim.split_journey_entries
same 'sim.split_journey_sources(uuid)' 'sim.split_journey_sources(p_member uuid)' $SJ sim.split_journey_sources
same 'sim.split_journey_achievements(uuid)' 'sim.split_journey_achievements(p_member uuid)' $SJ sim.split_journey_achievements
same 'sim.champions_counted_entries(timestamptz)' 'sim.champions_counted_entries(p_since timestamptz)' supabase/migrations/20270126500000_ux13_champions.sql sim.champions_counted_entries
same 'sim.champions_refresh()' 'sim.champions_refresh()' supabase/migrations/20270129400000_sp005_split_journey.sql sim.champions_refresh
if [ "$(q "select not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                              where n.nspname = 'sim' and coalesce(obj_description(p.oid, 'pg_proc'), '') ~ '20270130000000')
              and coalesce(col_description('sim.loyalty_ledger'::regclass, (select attnum from pg_attribute where attrelid = 'sim.loyalty_ledger'::regclass and attname = 'earning_source')), '') !~ '20270130000000'")" = t ]; then
  ok "the comments are as before"
else
  bad "a comment still names 20270130000000"
fi
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, reaction, award, amount, ledger row, shadow entry and switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
