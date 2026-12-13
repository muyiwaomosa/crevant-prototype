#!/usr/bin/env bash
# Tests the staging rollback of 20270127000000 (SP-PRODUCT-003 v3.1 Package B: the isolated shadow engine),
# scripts/db/staging-rollback-pkgb-shadow-engine.sql, against a LOCAL Supabase database. Called by
# scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='Package B'
SQL=scripts/db/staging-rollback-pkgb-shadow-engine.sql
PHRASE='REMOVE STAGING PACKAGE B'
V=20270127000000
PRESENT="to_regclass('sim.shadow_ledger') is not null"
NEXT_SQL=scripts/db/staging-rollback-pkga-my-split.sql
NEXT_LABEL='the Package A'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "another function using it" "create function public.zz_uses_pkgb() returns jsonb language sql as \$f\$ select sim.shadow_reconcile() \$f\$;" "another function uses an object of 20270127000000"
refuses_with "the switch turned on" "update ops.feature_switches set enabled = true where feature = 'shadow_engine';" "the shadow_engine switch was changed"
refuses_with "the switch changed and back" "insert into ops.feature_switch_events (feature, enabled, reason, changed_by) values ('shadow_engine', true, 'test', 'test');" "the shadow_engine switch was changed"
# The setups below bypass triggers and foreign keys for that one statement, inside the test's own transaction, which is
# rolled back: they stage the state, the rollback's refusal is what is tested.
refuses_with "a shadow entry recorded" "set local session_replication_role = replica;
  insert into sim.shadow_ledger (member_id, kind, points, source_key, config_version) values (gen_random_uuid(), 'referral', 20, 'shadow:referral:x:verified_registration', 'pilot-v3.1');
  set local session_replication_role = origin;" "recorded research data"
refuses_with "a configuration proposed" "insert into sim.shadow_configs (version, status, cents_per_1000, min_redemption, level_names, level_start_weeks, level_points, creator_share, reaction_original_share, repost_points, referral_milestones, referral_cap, qualify_account_age_days, qualify_active_days, qualify_window_days, grace_weeks, counted_reasons, time_zone, week_anchor, source, created_by)
  select 'pilot-test', 'draft', cents_per_1000, min_redemption, level_names, level_start_weeks, level_points, creator_share, reaction_original_share, repost_points, referral_milestones, referral_cap, qualify_account_age_days, qualify_active_days, qualify_window_days, grace_weeks, counted_reasons, time_zone, week_anchor, 'test', 'test' from sim.shadow_configs where version = 'pilot-v3.1';" "recorded research data"
# Every member, post, live award, live ledger and every other switch is kept.
others() { q "select concat_ws('|', (select count(*) from public.profiles), (select count(*) from social.posts),
                                  (select count(*) from sim.loyalty_awards), (select count(*) from sim.loyalty_ledger), (select count(*) from sim.points_ledger),
                                  (select string_agg(feature || '=' || enabled, ',' order by feature) from ops.feature_switches where feature <> 'shadow_engine'))"; }
OTHERS_BEFORE=$(others)
check_then_apply "select to_regclass('sim.shadow_ledger') is null and to_regclass('sim.shadow_configs') is null
                    and to_regclass('sim.shadow_pairs') is null and to_regclass('sim.shadow_reaction_links') is null
                    and to_regclass('sim.shadow_qualifications') is null and to_regclass('sim.shadow_runs') is null
                    and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                    where (n.nspname = 'sim' and p.proname like 'shadow\\_%') or p.proname like 'app\\_founder\\_shadow\\_%' or p.proname = 'shadow_integrity_report')
                    and not exists (select 1 from ops.feature_switches where feature = 'shadow_engine')
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) !~ 'shadow_engine'
                    and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'ops.feature_switches'::regclass and conname = 'feature_switches_feature_check')) ~ 'repost_mutes'
                    and to_regprocedure('public.app_earning_rules()') is not null"
if [ "$(others)" = "$OTHERS_BEFORE" ]; then
  ok "every member, post, live award, live ledger and other switch is kept"
else
  bad "rows changed: $OTHERS_BEFORE then $(others)"
fi
finish
