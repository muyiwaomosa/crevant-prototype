-- FOUNDER SQL (Staging, then Production), run as the owner in the SQL editor, after the tx-0.3 draft is loaded
-- (docs/sp-ux-002/v1.3/taxonomy/TX-0.3-LOAD.md, step 2). SP-UX-002 v1.3, 03-TAXONOMY.md Migration step 2: the new
-- tx-0.3 topics are "proposed" in the seed; in the activation copy (the loaded draft) they become "active", because
-- the label check, My Interests and search accept only active topics. Topics only: the 5 proposed interests stay
-- proposed (they can be chosen as subjects already, as in tx-0.2), the 3 deprecated topics stay deprecated.
-- Each change goes through taxonomy.edit_node, so it is recorded in taxonomy.changes with the reason. Touches only
-- the newest tx-0.3 draft; nothing reads a draft. Idempotent: a second run changes nothing.
-- Rehearsed by scripts/db/taxonomy-v03-load-test.sh.
do $$
declare
  v_version bigint := (select max(v.id) from taxonomy.versions v where v.release = 'tx-0.3' and v.status = 'draft');
  v_node text;
  n integer := 0;
begin
  if v_version is null then
    raise exception 'no tx-0.3 draft is loaded: run the load statement first (node scripts/taxonomy/load.mjs --sql ...)';
  end if;
  for v_node in select x.id from taxonomy.nodes x where x.version_id = v_version and x.kind = 'topic' and x.status = 'proposed' order by x.id loop
    perform taxonomy.edit_node(v_version, v_node, '{"status": "active"}'::jsonb, 'sql-editor',
                               'SP-UX-002 v1.3 tx-0.3 activation copy: approved new topic becomes active (03-TAXONOMY.md, Migration step 2)');
    n := n + 1;
  end loop;
  raise notice 'tx-0.3 draft %: % proposed topics made active; % topics active, % deprecated', v_version, n,
    (select count(*) from taxonomy.nodes x where x.version_id = v_version and x.kind = 'topic' and x.status = 'active'),
    (select count(*) from taxonomy.nodes x where x.version_id = v_version and x.kind = 'topic' and x.status = 'deprecated');
end $$;
