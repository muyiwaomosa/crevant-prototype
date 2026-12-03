-- Staging only: undoes 20270114000000 (SP-MVP-EXT-001 round 3, stream A: the
-- classification gate refuses an external provider whose prices are not set).
-- Never run it against a Production project. Tested locally by
-- scripts/db/rollback-classification-fail-closed-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-classification-fail-closed.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING CLASSIFICATION FAIL CLOSED' -f ...
--
-- Restores intel.gate exactly as 20270109000000 left it (no 'prices_not_set'
-- state), clears the comment 20270114000000 added and removes the migration
-- record. Nothing else changes: every setting, job, label and ledger entry is
-- kept.
--
-- Refuses, changing nothing, if the record or the 20270114000000 gate is
-- missing, a later migration is recorded, or the classification_real_provider
-- switch is on (taking the price check away while a paid provider may run
-- would loosen a spending control; switch it off first).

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING CLASSIFICATION FAIL CLOSED' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING CLASSIFICATION FAIL CLOSED';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270114000000')
     or to_regprocedure('intel.gate(bigint)') is null
     or (select p.prosrc from pg_proc p where p.oid = to_regprocedure('intel.gate(bigint)')) !~ 'prices_not_set' then
    raise exception 'refused: expected objects are missing (20270114000000 classification fail closed), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270114000000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if ops.feature_on('classification_real_provider') then
    raise exception 'refused, nothing changed: the classification_real_provider switch is on (switch it off first)';
  end if;
end $$;

lock table intel.settings in share row exclusive mode;

-- intel.gate exactly as 20270109000000 created it.
create or replace function intel.gate(p_estimate_micro_usd bigint default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s intel.settings%rowtype;
  v_today date := (pg_catalog.now() at time zone 'utc')::date;
  v_day bigint;
  v_month bigint;
  v_version text := intel.current_taxonomy_version();
  v_state text := 'ok';
  v_left bigint;
  v_real boolean := ops.feature_on('classification_real_provider');
begin
  select * into s from intel.settings where id;
  v_day := coalesce((select sum(l.cost_micro_usd) from intel.spend_ledger l where l.day = v_today), 0);
  v_month := coalesce((select sum(l.cost_micro_usd) from intel.spend_ledger l
                       where l.day >= pg_catalog.date_trunc('month', v_today)::date), 0);
  v_left := least(coalesce((s.daily_cap_usd * 1000000)::bigint, 0) - v_day,
                  coalesce((s.monthly_cap_usd * 1000000)::bigint, 0) - v_month);
  if not ops.feature_on('content_classification') then
    v_state := 'off';
  elsif s.daily_cap_usd is null or s.monthly_cap_usd is null then
    v_state := 'caps_not_set';
  elsif s.provider <> 'stub' and not v_real then
    -- Any external (paid) provider: refused unless its own switch is on ...
    v_state := 'real_provider_off';
  elsif s.provider <> 'stub' and not s.shadow_mode then
    -- ... and labels stay in shadow mode.
    v_state := 'shadow_required';
  elsif v_month + greatest(coalesce(p_estimate_micro_usd, 0), 0) > (s.monthly_cap_usd * 1000000)::bigint
        or v_month >= (s.monthly_cap_usd * 1000000)::bigint then
    v_state := 'monthly_cap_reached';
  elsif v_day + greatest(coalesce(p_estimate_micro_usd, 0), 0) > (s.daily_cap_usd * 1000000)::bigint
        or v_day >= (s.daily_cap_usd * 1000000)::bigint then
    v_state := 'daily_cap_reached';
  elsif v_version is null then
    v_state := 'no_taxonomy';
  end if;
  return pg_catalog.jsonb_build_object(
    'go', v_state = 'ok',
    'state', v_state,
    'remaining_micro_usd', greatest(v_left, 0),
    'settings', pg_catalog.jsonb_build_object(
      'provider', s.provider, 'model', s.model, 'prompt_version', s.prompt_version,
      'taxonomy_version', v_version,
      'accept_threshold', s.accept_threshold, 'review_threshold', s.review_threshold,
      'calibration', s.calibration, 'shadow_mode', s.shadow_mode,
      'price_input_per_mtok_usd', s.price_input_per_mtok_usd, 'price_output_per_mtok_usd', s.price_output_per_mtok_usd,
      'max_attempts', s.max_attempts, 'batch_size', s.batch_size,
      'real_provider_switch', v_real,
      'caps_set', s.daily_cap_usd is not null and s.monthly_cap_usd is not null,
      'eligibility', s.eligibility,
      'input_slots', s.input_slots,
      'outcomes_switch', ops.feature_on('classification_outcomes')));
end;
$$;

comment on function intel.gate(bigint) is null;
revoke all on function intel.gate(bigint) from public, anon, authenticated;

delete from supabase_migrations.schema_migrations where version = '20270114000000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: intel.gate is restored to 20270109000000 (no prices_not_set state); every setting, job, label and ledger entry was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the restore succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
