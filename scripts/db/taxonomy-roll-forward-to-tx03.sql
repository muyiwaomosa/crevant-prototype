-- FOUNDER SQL (Staging, then Production), run as the owner in the SQL editor, only after
-- scripts/db/taxonomy-rollback-to-tx02.sql: re-activates the stored tx-0.3 (with its activation copy) and retires
-- tx-0.2 again. A release name loads only once (taxonomy.load_version, release_exists) and only a draft can be
-- activated, so the stored version is switched back the way the rollback did it: the same lock, the stable-ids check
-- of taxonomy.activate_version (every tx-0.2 node id is in tx-0.3), both steps recorded in taxonomy.changes with the
-- reason. No node, mapping, post, post label or member interest is touched. Refused unless tx-0.2 is active and a
-- retired tx-0.3 is stored. One statement, all or nothing. Rehearsed by scripts/db/taxonomy-v03-load-test.sh.
do $$
declare
  v_reason text := 'SP-UX-002 v1.3 roll forward: tx-0.3 re-activated after a rollback, tx-0.2 retired';
  v_cur bigint;
  v_next bigint;
  v_missing text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('taxonomy.activate', 0));
  v_cur := taxonomy.active_version();
  if v_cur is null or (select v.release from taxonomy.versions v where v.id = v_cur) is distinct from 'tx-0.2' then
    raise exception 'refused: the active taxonomy version is not tx-0.2 (active: %)',
      coalesce((select v.release || ' #' || v.id from taxonomy.versions v where v.id = v_cur), 'none');
  end if;
  v_next := (select max(v.id) from taxonomy.versions v where v.release = 'tx-0.3' and v.status = 'retired');
  if v_next is null then
    raise exception 'refused: no retired tx-0.3 version is stored (load, copy and activate it the first time instead)';
  end if;
  select pg_catalog.string_agg(o.id, ', ' order by o.id) into v_missing from taxonomy.nodes o
  where o.version_id = v_cur and not exists (select 1 from taxonomy.nodes n where n.version_id = v_next and n.id = o.id);
  if v_missing is not null then
    raise exception 'refused: tx-0.3 lacks node ids of tx-0.2: %', pg_catalog.left(v_missing, 400);
  end if;
  update taxonomy.versions set status = 'retired', retired_at = pg_catalog.now() where id = v_cur;
  insert into taxonomy.changes (version_id, action, reason, changed_by) values (v_cur, 'retire', v_reason, 'sql-editor');
  update taxonomy.versions set status = 'active', activated_at = pg_catalog.now(), retired_at = null where id = v_next;
  insert into taxonomy.changes (version_id, action, after, reason, changed_by)
  values (v_next, 'activate', pg_catalog.jsonb_build_object('replaces', v_cur, 'roll_forward', true), v_reason, 'sql-editor');
  raise notice 'tx-0.3 (version %) is active again; tx-0.2 (version %) is retired', v_next, v_cur;
end $$;
