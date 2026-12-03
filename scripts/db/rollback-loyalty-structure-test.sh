#!/usr/bin/env bash
# Tests the staging rollback of 20270113000000 (SP-MVP-EXT-001 round 3 stream
# L: the loyalty structure and integrity governance on the C2 engine),
# scripts/db/staging-rollback-loyalty-structure.sql, against a LOCAL Supabase
# database. Called by scripts/db/rollback-test.sh, newest first.
set -uo pipefail
cd "$(dirname "$0")/../.."
NAME='loyalty structure'
SQL=scripts/db/staging-rollback-loyalty-structure.sql
PHRASE='REMOVE STAGING LOYALTY STRUCTURE'
V=20270113000000
PRESENT="to_regclass('sim.loyalty_authority_events') is not null and to_regprocedure('ops.set_loyalty_candidate_in_force(text, text, text)') is not null"
NEXT_SQL=scripts/db/staging-rollback-discover-ranking.sql
NEXT_LABEL='the Discover ranking'
. scripts/db/rollback-ext-lib.sh
common_refusals
refuses_with "a configuration put in force" "select ops.set_loyalty_fallback_in_force('founder', 'rollback test');" "control changes, awards or ledger entries"
refuses_with "a delegation recorded" "select ops.set_loyalty_delegate('founder', 'ops.oncall', 'emergency', 1, 'rollback test');" "a delegation or another founder actor"
refuses_with "a new configuration" "insert into sim.loyalty_configs select (jsonb_populate_record(null::sim.loyalty_configs, to_jsonb(c) || '{\"version\": \"l3-rollback\", \"approved\": false}')).* from sim.loyalty_configs c where version = 'loyalty-v0';" "designations, configurations"
refuses_with "another function using the structure" "create function public.zz_uses_structure() returns text language sql as 'select sim.loyalty_actor_authority(''founder'', ''all'')';" "another function uses"
# The five C2 functions come back exactly as 20270110000000 wrote them (their text in the rollback file).
restored() { q "select string_agg(md5(prosrc), ',' order by oid::regprocedure::text) from pg_proc
                where oid in ('sim.loyalty_slot(sim.loyalty_configs, uuid, uuid, timestamptz)'::regprocedure,
                              'sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz)'::regprocedure,
                              'sim.loyalty_award(uuid, uuid)'::regprocedure, 'public.app_loyalty_summary()'::regprocedure,
                              'public.app_founder_loyalty_overview(timestamptz, timestamptz)'::regprocedure)"; }
expected=$(psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 2>/dev/null <<SQL | tail -1
begin;
\o /dev/null
$(sed -n '/^-- The five C2 functions/,/^comment on function sim.loyalty_progress/p' "$SQL")
\o
select string_agg(md5(prosrc), ',' order by oid::regprocedure::text) from pg_proc
where oid in ('sim.loyalty_slot(sim.loyalty_configs, uuid, uuid, timestamptz)'::regprocedure,
              'sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz)'::regprocedure,
              'sim.loyalty_award(uuid, uuid)'::regprocedure, 'public.app_loyalty_summary()'::regprocedure,
              'public.app_founder_loyalty_overview(timestamptz, timestamptz)'::regprocedure);
rollback;
SQL
)
check_then_apply "select to_regclass('sim.loyalty_authority_events') is null and to_regclass('sim.loyalty_config_roles') is null
                    and to_regprocedure('ops.set_loyalty_candidate_in_force(text, text, text)') is null
                    and to_regprocedure('sim.loyalty_progress_at(sim.loyalty_configs, uuid, uuid, timestamptz, boolean)') is null
                    and to_regprocedure('sim.loyalty_expire_holds(uuid)') is null
                    and to_regprocedure('sim.loyalty_progress(sim.loyalty_configs, uuid, uuid, timestamptz)') is not null
                    and to_regprocedure('ops.set_loyalty_config(text, text, text)') is not null
                    and not exists (select 1 from pg_constraint where conname = 'loyalty_configs_never_alone')
                    and not exists (select 1 from pg_attribute where attrelid = 'sim.loyalty_emergency'::regclass and attname in ('review_by', 'max_days') and not attisdropped)
                    and not exists (select 1 from pg_attribute where attrelid = 'sim.loyalty_control_events'::regclass and attname in ('txid', 'authority') and not attisdropped)
                    and not exists (select 1 from pg_trigger where tgrelid in ('sim.loyalty_settings'::regclass, 'sim.loyalty_emergency'::regclass, 'sim.loyalty_control_events'::regclass) and not tgisinternal and tgname like 'loyalty\_%'
                                    and tgname not like '%append_only')
                    and (select count(*) from sim.loyalty_configs) = 2 and to_regclass('discover.ranking_config') is not null"
if [ -n "$expected" ] && [ "$(restored)" = "$expected" ] && ! q "select string_agg(prosrc, ' ') from pg_proc where proname like 'loyalty\_%' or proname like 'app\_%loyalty%'" | grep -qE 'loyalty_emergency_effective|loyalty_expire_holds|loyalty_safety_exempt'; then
  ok "the five C2 functions are restored as 20270110000000 wrote them, with no trace of the structure"
else
  bad "the C2 functions were not restored ($expected vs $(restored))"
fi
after=$(kept)
if [ "$after" = "$KEPT_BEFORE" ]; then ok "every member, post, video session and switch is kept"; else bad "rows changed: $KEPT_BEFORE then $after"; fi
finish
