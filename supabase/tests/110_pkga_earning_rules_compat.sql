-- Staging-safe, read-only: the SP-PRODUCT-003 release dependency fix (20270127600000). public.app_earning_rules reads
-- the PTS-2 playback limit (sim.video_attention_policy) only behind an existence check and through a dynamic statement,
-- so it answers on a database without PTS-2 (member Production while 20270126800000 is held); still owner-run, stable,
-- with an empty search path, members only and writing nothing. Catalog reads only. Skipped until 20270127600000 is
-- applied.

\set ON_ERROR_STOP on
select coalesce(position('v_max_rate' in pg_get_functiondef(to_regprocedure('public.app_earning_rules()'))) > 0, false) as compat_applied \gset
\if :compat_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'public.app_earning_rules()'::regprocedure;
  d text := pg_get_functiondef('public.app_earning_rules()'::regprocedure);
begin
  if position('if to_regprocedure(''sim.video_attention_policy()'') is not null then' in d) = 0
     or position('execute ''select (sim.video_attention_policy() ->> ''''max_rate'''')::numeric'' into v_max_rate' in d) = 0 then
    bad := bad || 'app_earning_rules reads the PTS-2 playback limit without its existence check'::text;
  end if;
  if d ~ '\(sim\.video_attention_policy\(\) ->> ''max_rate''\)::numeric\)' then
    bad := bad || 'app_earning_rules still calls sim.video_attention_policy directly'::text;
  end if;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
    bad := bad || 'app_earning_rules is not owner-run, stable, with an empty search path'::text;
  end if;
  if has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE') then
    bad := bad || 'app_earning_rules is callable anonymously or not by members'::text;
  end if;
  if d ~* '(insert\s+into|update\s+[a-z_.]+\s+set|delete\s+from)' then
    bad := bad || 'app_earning_rules writes'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: earning rules compat: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: earning rules compat: the PTS-2 playback limit is read only where PTS-2 is applied; members only; read-only';
end $$;

\else
\echo 'SKIP: 110_pkga_earning_rules_compat.sql (20270127600000 not applied)'
\endif
