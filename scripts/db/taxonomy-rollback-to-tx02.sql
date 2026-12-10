-- FOUNDER SQL (Staging, then Production), run as the owner in the SQL editor. SP-UX-002 v1.3 rollback of the
-- taxonomy (03-TAXONOMY.md, Migration step 6; AC-5-4): re-activates the stored tx-0.2 version and retires tx-0.3.
--
-- Why not public.app_founder_taxonomy_activate: it activates only a draft, and refuses a version that lacks a node
-- id of the active one (taxonomy.activate_version, node_missing). The stored tx-0.2 is retired, not a draft, and
-- tx-0.2 cannot be loaded again (release_exists; a copy under a new name would lack the topics tx-0.3 added), so
-- neither path can go back. This does what activate_version
-- does (the same lock, the same retire and activate, both recorded in taxonomy.changes with the reason), in the
-- other direction, on the versions already stored. No node, mapping, post, post label or member interest is
-- touched: labels and interests that name tx-0.3-only topics keep their ids and show again when tx-0.3 is active.
-- Refused unless tx-0.3 is the active version and a retired tx-0.2 is stored. One statement, all or nothing.
-- Roll forward afterwards: scripts/db/taxonomy-roll-forward-to-tx03.sql (a release name loads only once, so the
-- stored tx-0.3, with its activation copy, is re-activated the same way).
-- Rehearsed by scripts/db/taxonomy-v03-load-test.sh.
do $$
declare
  v_reason text := 'SP-UX-002 v1.3 rollback: tx-0.2 re-activated, tx-0.3 retired (03-TAXONOMY.md, Migration step 6)';
  v_cur bigint;
  v_prev bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('taxonomy.activate', 0));
  v_cur := taxonomy.active_version();
  if v_cur is null or (select v.release from taxonomy.versions v where v.id = v_cur) is distinct from 'tx-0.3' then
    raise exception 'refused: the active taxonomy version is not tx-0.3 (active: %)',
      coalesce((select v.release || ' #' || v.id from taxonomy.versions v where v.id = v_cur), 'none');
  end if;
  v_prev := (select max(v.id) from taxonomy.versions v where v.release = 'tx-0.2' and v.status = 'retired');
  if v_prev is null then
    raise exception 'refused: no retired tx-0.2 version is stored';
  end if;
  update taxonomy.versions set status = 'retired', retired_at = pg_catalog.now() where id = v_cur;
  insert into taxonomy.changes (version_id, action, reason, changed_by) values (v_cur, 'retire', v_reason, 'sql-editor');
  update taxonomy.versions set status = 'active', activated_at = pg_catalog.now(), retired_at = null where id = v_prev;
  insert into taxonomy.changes (version_id, action, after, reason, changed_by)
  values (v_prev, 'activate', pg_catalog.jsonb_build_object('replaces', v_cur, 'rollback', true), v_reason, 'sql-editor');
  raise notice 'tx-0.2 (version %) is active again; tx-0.3 (version %) is retired', v_prev, v_cur;
end $$;
