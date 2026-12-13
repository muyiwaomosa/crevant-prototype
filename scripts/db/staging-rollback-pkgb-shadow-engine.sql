-- Staging only: undoes 20270127000000 (SP-PRODUCT-003 v3.1 Package B: the isolated shadow engine). Never run it
-- against a Production project. Tested locally by scripts/db/rollback-pkgb-shadow-engine-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-pkgb-shadow-engine.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING PACKAGE B' -f ...
--
-- The migration only added objects (it redefines nothing), so this drops them: the five founder functions, the
-- engine's helpers, the six shadow tables, the shadow_engine switch and the migration record. Nothing live is touched.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, the switch was
-- ever changed (its history is kept), the engine ever recorded anything (shadow entries, runs, qualifications, reaction
-- links or a configuration other than the seeded pilot-v3.1 are the founder's research record and are kept), or
-- another function uses an object of the migration.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING PACKAGE B' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING PACKAGE B';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270127000000')
     or to_regclass('sim.shadow_configs') is null or to_regclass('sim.shadow_ledger') is null
     or to_regclass('sim.shadow_pairs') is null or to_regclass('sim.shadow_reaction_links') is null
     or to_regclass('sim.shadow_qualifications') is null or to_regclass('sim.shadow_runs') is null
     or to_regprocedure('public.app_founder_shadow_run()') is null or to_regprocedure('ops.shadow_integrity_report(integer)') is null
     or not exists (select 1 from ops.feature_switches where feature = 'shadow_engine') then
    raise exception 'refused: expected objects are missing (20270127000000 Package B), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270127000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.feature_switches where feature = 'shadow_engine' and enabled)
     or exists (select 1 from ops.feature_switch_events where feature = 'shadow_engine') then
    raise exception 'refused, nothing changed: the shadow_engine switch was changed (its history is kept)';
  end if;
  if exists (select 1 from sim.shadow_ledger) or exists (select 1 from sim.shadow_runs)
     or exists (select 1 from sim.shadow_qualifications) or exists (select 1 from sim.shadow_pairs)
     or exists (select 1 from sim.shadow_reaction_links)
     or exists (select 1 from sim.shadow_configs where version <> 'pilot-v3.1') then
    raise exception 'refused, nothing changed: the shadow engine recorded research data (kept)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and not (n.nspname = 'sim' and p.proname like 'shadow\_%')
      and not (n.nspname = 'public' and p.proname like 'app\_founder\_shadow\_%')
      and not (n.nspname = 'ops' and p.proname = 'shadow_integrity_report')
      and (p.prosrc ~ '\m(app_founder_shadow_[a-z_]+|sim\.shadow_[a-z_]+|ops\.shadow_integrity_report)\M' or p.prosrc ~ '''shadow_engine''')) then
    raise exception 'refused, nothing changed: another function uses an object of 20270127000000';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;

drop function public.app_founder_shadow_run();
drop function public.app_founder_shadow_report(integer);
drop function public.app_founder_shadow_redeem(uuid, integer, text);
drop function public.app_founder_shadow_config_propose(jsonb);
drop function public.app_founder_shadow_config_activate(text);
drop function sim.shadow_run(text, integer);
drop function sim.shadow_reconcile();
drop function ops.shadow_integrity_report(integer);
drop function sim.shadow_live_figures(text[]);
drop function sim.shadow_eligibility(uuid);
drop function sim.shadow_balance(uuid);
drop function sim.shadow_award_valid(sim.loyalty_awards, text[]);
drop function sim.shadow_active_days(uuid, text);
drop function sim.shadow_level(integer, integer[]);
drop function sim.shadow_config_active();
drop table sim.shadow_runs;
drop table sim.shadow_qualifications;
drop table sim.shadow_reaction_links;
drop table sim.shadow_pairs;
drop table sim.shadow_ledger;
drop function sim.shadow_append_only();
drop trigger shadow_configs_guard on sim.shadow_configs;
drop function sim.shadow_config_guard();
drop function sim.shadow_config_valid(sim.shadow_configs);
drop table sim.shadow_configs;

-- The switch, and the switch list without it (every other switch kept, in order).
delete from ops.feature_switches where feature = 'shadow_engine';
do $$
declare
  v_list text[];
begin
  v_list := array(select m[1] from pg_catalog.regexp_matches(
                    (select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                     where c.conrelid = 'ops.feature_switches'::regclass and c.conname = 'feature_switches_feature_check'),
                    '''([a-z_0-9]+)''', 'g') m);
  if pg_catalog.cardinality(v_list) = 0 or not ('ads' = any (v_list)) then
    raise exception 'the switch list could not be read';
  end if;
  v_list := array(select l.x from unnest(v_list) with ordinality l(x, o) where l.x <> 'shadow_engine' order by l.o);
  alter table ops.feature_switches drop constraint feature_switches_feature_check;
  execute pg_catalog.format('alter table ops.feature_switches add constraint feature_switches_feature_check check (feature in (%s))',
                            (select pg_catalog.string_agg(pg_catalog.quote_literal(l.x), ', ' order by l.o) from unnest(v_list) with ordinality as l(x, o)));
end $$;

delete from supabase_migrations.schema_migrations where version = '20270127000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: Package B is removed (the shadow engine, its tables, founder functions and switch are gone); nothing live was touched, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
