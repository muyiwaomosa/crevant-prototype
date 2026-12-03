-- Staging-safe, read-only: SP-MVP-EXT-001 round 3 stream A (20270114000000).
-- Spend accounting has no gaps a caller could open:
--   * the spend ledger is append-only (no update, delete or truncate) and
--     holds no content (ids, token counts and cost only);
--   * nobody but the service role can call the worker functions, and no
--     member role can read or write any classification table;
--   * svc_classify_complete records spend before it looks at the lease, so a
--     late, retried, dead or lost result is still counted;
--   * the caps and prices cannot be negative, and the daily cap can never be
--     above the monthly cap.
-- Catalog reads only. Skipped until classification is applied.

\set ON_ERROR_STOP on
select to_regnamespace('intel') is not null as classification_applied \gset
\if :classification_applied

do $$
declare
  bad text[];
  src text;
begin
  if (select count(*) from pg_trigger t where t.tgrelid = 'intel.spend_ledger'::regclass and not t.tgisinternal
      and t.tgfoid = 'ops.history_append_only()'::regprocedure) < 2 then
    raise exception 'FAIL: classification spend: the spend ledger is not append-only (update, delete and truncate)';
  end if;
  select coalesce(array_agg(a.attname::text), '{}') into bad
  from pg_attribute a
  where a.attrelid = 'intel.spend_ledger'::regclass and a.attnum > 0 and not a.attisdropped
    and a.attname not in ('id', 'occurred_at', 'day', 'job_id', 'provider', 'model', 'input_tokens', 'output_tokens', 'cost_micro_usd');
  if cardinality(bad) > 0 then
    raise exception 'FAIL: classification spend: the ledger gained columns that could hold content: %', bad;
  end if;

  select coalesce(array_agg(p.oid::regprocedure::text), '{}') into bad
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'svc\_classify\_%'
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
         or not has_function_privilege('service_role', p.oid, 'execute'));
  if cardinality(bad) > 0 then
    raise exception 'FAIL: classification spend: worker functions callable by members, or not by the worker: %', bad;
  end if;
  select coalesce(array_agg(c.oid::regclass::text), '{}') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'intel' and c.relkind in ('r', 'p', 'v', 'm')
    and (has_table_privilege('anon', c.oid, 'select,insert,update,delete') or has_table_privilege('authenticated', c.oid, 'select,insert,update,delete'));
  if cardinality(bad) > 0 then
    raise exception 'FAIL: classification spend: member roles can reach classification tables: %', bad;
  end if;

  select p.prosrc into src from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'svc_classify_complete';
  if src is null or strpos(src, 'insert into intel.spend_ledger') = 0
     or strpos(src, 'insert into intel.spend_ledger') > strpos(src, 'return ''lease_lost''') then
    raise exception 'FAIL: classification spend: svc_classify_complete does not record spend before the lease check';
  end if;

  if not exists (select 1 from pg_constraint where conrelid = 'intel.settings'::regclass and conname = 'settings_caps')
     or (select count(*) from pg_constraint where conrelid = 'intel.settings'::regclass and contype = 'c'
         and pg_get_constraintdef(oid) ~ '(daily_cap_usd >= |monthly_cap_usd >= |price_input_per_mtok_usd >= |price_output_per_mtok_usd >= )') < 4 then
    raise exception 'FAIL: classification spend: caps or prices may be negative, or the daily cap may exceed the monthly cap';
  end if;
  raise notice 'PASS: classification spend: append-only ledger without content, worker-only functions, no member access, spend recorded before the lease check, non-negative caps and prices';
end $$;

\else
\echo 'Skipped 080_classification_spend_integrity.sql: 20270105000000 is not applied here.'
\endif
