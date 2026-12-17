-- Staging-safe, read-only: SP-PRODUCT-004, reports of a sequenced take keep its pieces (20270128400000).
--   * app_report stores a take's pieces in the snapshot; the drain and the storage panel hold every file a kept
--     snapshot names through ops.snapshot_holds_path, and the drain never takes a clip of a live take;
--   * app_mod_report_segments is owner-run with an empty search path, read-only, moderators only (members cannot be
--     refused by grants alone: it checks social.current_moderator()); visitors cannot call it; the hold rule is closed;
--   * every kept snapshot's clip that is queued for deletion is still undeleted (reported counts);
--   * nothing here touches points, awards or ledgers.
-- Catalog and count reads only. Skipped until 20270128400000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('public.app_mod_report_segments(uuid)') is not null as sp004_evidence_applied \gset
\if :sp004_evidence_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure := 'public.app_mod_report_segments(uuid)'::regprocedure;
  v_reports bigint;
  v_pieces bigint;
  v_lost bigint;
begin
  if position('social.take_segments' in pg_get_functiondef('public.app_report(text, uuid, text, text)'::regprocedure)) = 0 then
    bad := bad || 'reports do not keep a take''s pieces'::text;
  end if;
  if position('ops.snapshot_holds_path(r.snapshot, q.path)' in pg_get_functiondef('public.svc_media_drain_claim(integer)'::regprocedure)) = 0
     or position('social.take_segments' in pg_get_functiondef('public.svc_media_drain_claim(integer)'::regprocedure)) = 0 then
    bad := bad || 'the drain does not hold reported clips or the clips of live takes'::text;
  end if;
  if position('ops.snapshot_holds_path' in pg_get_functiondef('public.app_mod_media_status()'::regprocedure)) = 0 then
    bad := bad || 'the storage panel does not count held clips'::text;
  end if;
  if position('segments' in pg_get_functiondef('ops.snapshot_holds_path(jsonb, text)'::regprocedure)) = 0
     or has_function_privilege('authenticated', 'ops.snapshot_holds_path(jsonb, text)', 'EXECUTE')
     or has_function_privilege('anon', 'ops.snapshot_holds_path(jsonb, text)', 'EXECUTE') then
    bad := bad || 'the hold rule does not cover clips or is open to members'::text;
  end if;
  if not (select prosecdef and provolatile = 's' and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
     or position('social.current_moderator()' in (select prosrc from pg_proc where oid = f)) = 0
     or not has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
    bad := bad || 'app_mod_report_segments is not owner-run, read-only and for moderators only'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('ops', 'public') and p.proname in ('app_mod_report_segments', 'snapshot_holds_path')
               and p.prosrc ~ '(sim\.|ledger|points|award)') then
    bad := bad || 'an evidence function touches points, awards or ledgers'::text;
  end if;
  select count(*), coalesce(sum(jsonb_array_length(r.snapshot -> 'segments')), 0)
  into v_reports, v_pieces
  from ops.content_reports r where jsonb_typeof(r.snapshot -> 'segments') = 'array';
  select count(*) into v_lost
  from ops.media_deletions q
  where q.deleted_at is not null
    and exists (select 1 from ops.content_reports r where r.snapshot is not null and ops.snapshot_holds_path(r.snapshot, q.path)
                  and r.created_at < q.deleted_at);
  if v_lost > 0 then
    bad := bad || format('%s file(s) a kept report holds were deleted', v_lost);
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004 take report evidence: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004 take report evidence: reports keep a take''s pieces; the drain holds reported clips and never takes a live take''s; moderators only; nothing touches points or ledgers (% reports holding % pieces, none of their files deleted)',
    v_reports, v_pieces;
end $$;

\else
\echo 'SKIP: 118_sp004_take_report_evidence.sql (20270128400000 not applied)'
\endif
