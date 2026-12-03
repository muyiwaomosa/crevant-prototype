-- Staging-safe, read-only: SP-MVP-EXT-001 round 3, stream T (20270112000000),
-- founder direction of Dec 3 (consolidated), section 5: on whatever taxonomy
-- versions are loaded, Trust and intimacy and cultural community keep their
-- protective tiers, the Ask purpose is never goal eligible and carries member
-- wording, and no mapping waiting for a human reviewer is served. Reads the
-- stored taxonomy only (reference data, no personal data). Skipped until
-- applied; each node check is skipped where that node is not loaded.
--
-- Proves: Trust & intimacy (top.intimacy) is high; "Connect with my cultural
-- community" (goal.community.belonging.culture) and "Build trust and
-- closeness" (goal.relationships.marriage.trust) are high; Cultural
-- communities (top.cultural_communities) is at least elevated; every mapping
-- touching any of them is high sensitivity when it touches a high node and
-- then never proposed_active; an active Ask (pur.ask) has a member label and
-- is never goal eligible; the server read (taxonomy.usable_mappings) and the
-- member read (app_taxonomy) of the active version never include a mapping
-- pending human review or retired; and no member-level store keeps a
-- taxonomy node a member did not choose (labels describe posts only).

\set ON_ERROR_STOP on
select to_regprocedure('public.app_taxonomy_delegate_review_mapping(bigint, text, text, text, text, text, text)') is not null as taxonomy_review_applied \gset
\if :taxonomy_review_applied

do $$
declare
  bad text[] := '{}';
  r record;
  versions integer := (select count(*) from taxonomy.versions);
begin
  for r in select n.version_id, n.id, n.sensitivity from taxonomy.nodes n
           where n.id in ('top.intimacy', 'goal.community.belonging.culture', 'goal.relationships.marriage.trust') and n.sensitivity <> 'high' loop
    bad := bad || format('%s is %s in version %s (high expected)', r.id, r.sensitivity, r.version_id);
  end loop;
  for r in select n.version_id, n.id from taxonomy.nodes n where n.id = 'top.cultural_communities' and n.sensitivity = 'standard' loop
    bad := bad || format('top.cultural_communities is standard in version %s', r.version_id);
  end loop;
  -- A mapping touching a high node is high sensitivity and never in use without a human reviewer.
  if exists (select 1 from taxonomy.mappings m
             where exists (select 1 from taxonomy.nodes n where n.version_id = m.version_id and n.id in (m.from_id, m.to_id) and n.sensitivity = 'high')
               and (not m.high_sensitivity or m.review_status = 'proposed_active')) then
    bad := bad || 'a mapping touching a high sensitivity node is in use without a human reviewer'::text;
  end if;
  -- Ask: member wording, never goal eligible.
  for r in select n.version_id from taxonomy.nodes n
           where n.id = 'pur.ask' and n.status = 'active'
             and (n.member_label is null or coalesce((n.attributes ->> 'goal_eligible')::boolean, false)) loop
    bad := bad || format('pur.ask is active in version %s without member wording, or goal eligible', r.version_id);
  end loop;
  -- Never served while pending or retired: the server read and the member read.
  if exists (select 1 from taxonomy.usable_mappings() u
             join taxonomy.mappings m on m.version_id = taxonomy.active_version() and (m.from_id, m.relation, m.to_id) = (u.from_id, u.relation, u.to_id)
             where m.review_status not in ('proposed_active', 'active')) then
    bad := bad || 'the server read serves a mapping pending review or retired'::text;
  end if;
  if position('m.review_status in (''proposed_active'', ''active'')' in (select prosrc from pg_proc where oid = 'public.app_taxonomy()'::regprocedure)) = 0 then
    bad := bad || 'the member read does not filter mappings by review status'::text;
  end if;
  -- Member-level stores keep only what the member chose: no store of the focus,
  -- signals or discover schemas has a column filled from post labels.
  if exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace s on s.oid = c.relnamespace
             where s.nspname = 'intel' and c.relname = 'post_labels' and not t.tgisinternal
               and exists (select 1 from pg_proc p where p.oid = t.tgfoid and p.prosrc ~ '(focus\.member_|signals\.|discover\.member_settings)')) then
    bad := bad || 'a post label is written into a member-level store'::text;
  end if;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: sensitive taxonomy nodes: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: sensitive taxonomy nodes: across % loaded version(s), Trust & intimacy and the trust and cultural community aspirations are high, cultural communities at least elevated, mappings touching a high node never in use without a reviewer, Ask (where active) has member wording and is never goal eligible; nothing pending (% in the active version) is served; no post label reaches a member-level store',
    versions, (select count(*) from taxonomy.mappings where version_id = taxonomy.active_version() and review_status = 'pending_human_review');
end $$;

\else
\echo 'Skipped 078_taxonomy_sensitive_nodes.sql: 20270112000000 is not applied here.'
\endif
