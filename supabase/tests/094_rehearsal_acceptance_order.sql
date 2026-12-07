-- Staging-safe, read-only: SP-ACT-001 R3.2 defect fix, the synthetic settlement
-- rehearsal records each synthetic fan's member document acceptances before it
-- grants the fan membership (20270124200000).
--   * in ops.synthetic_settlement_rehearsal the ops.policy_acceptances insert
--     comes before ops.grant_member_access, once each;
--   * everything else is as 20270122000000 made it: the signature, result,
--     volatility, security definer, empty search path, owner only (no client
--     role may call it), the member Production refusal, the close through the
--     settlement engine and the rollback that always happens;
--   * its comment names the fix.
-- Catalog reads only. Skipped until 20270124200000 is applied.

\set ON_ERROR_STOP on
select coalesce(pg_catalog.obj_description(to_regprocedure('ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)'), 'pg_proc'), '')
       like '%20270124200000%' as rehearsal_order_applied \gset
\if :rehearsal_order_applied

do $$
declare
  bad text[] := '{}';
  r record;
  accept integer;
  grant_at integer;
begin
  select p.prosrc, p.prosecdef, p.provolatile, p.proconfig, pg_catalog.pg_get_function_result(p.oid) as res,
         pg_catalog.pg_get_function_identity_arguments(p.oid) as args, pg_catalog.pg_get_userbyid(p.proowner) as owner into r
  from pg_proc p where p.oid = 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)'::regprocedure;
  accept := position('insert into ops.policy_acceptances' in r.prosrc);
  grant_at := position('perform ops.grant_member_access(v_fan' in r.prosrc);
  if accept = 0 or grant_at = 0 or accept > grant_at
     or (select count(*) from regexp_matches(r.prosrc, 'insert into ops\.policy_acceptances', 'g')) <> 1
     or (select count(*) from regexp_matches(r.prosrc, 'ops\.grant_member_access\(', 'g')) <> 1 then
    bad := bad || 'the rehearsal does not record each fan''s document acceptances before its membership, once each'::text;
  end if;
  if r.res <> 'jsonb' or r.args <> 'p_actor text, p_reason text, p_fans integer, p_month date, p_revenue_cents bigint'
     or not r.prosecdef or r.provolatile <> 'v' or coalesce(array_to_string(r.proconfig, ','), '') not like '%search_path=""%' then
    bad := bad || 'the rehearsal changed its signature, result, volatility, security or search path'::text;
  end if;
  if has_function_privilege('anon', 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)', 'execute')
     or has_function_privilege('authenticated', 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)', 'execute')
     or has_function_privilege('service_role', 'ops.synthetic_settlement_rehearsal(text, text, integer, date, bigint)', 'execute') then
    bad := bad || 'the rehearsal is callable by a client role'::text;
  end if;
  if position('env_identity.marker' in r.prosrc) = 0 or position('errcode = ''SPRH1''' in r.prosrc) = 0
     or position('exception when sqlstate ''SPRH1''' in r.prosrc) = 0 or position('sim.close_month_consolidated(v_month' in r.prosrc) = 0
     or position('set_external_access' in r.prosrc) > 0 then
    bad := bad || 'the rehearsal does not refuse member Production, close through the engine and always roll back, or touches the launch gate'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: rehearsal acceptance order: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: rehearsal acceptance order: each synthetic fan''s documents are accepted before its membership; the rehearsal is otherwise unchanged (owner only, refuses member Production, always rolled back)';
end $$;

\else
\echo 'Skipped 094_rehearsal_acceptance_order.sql: 20270124200000 is not applied here.'
\endif
