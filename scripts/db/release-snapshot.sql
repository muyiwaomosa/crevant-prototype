-- READ ONLY. A fingerprint of every table in the rewards (sim) and operations
-- (ops) schemas: row count and an order-independent hash of the rows. Run it
-- just before and just after a database release; every table that existed
-- before must show the same row count and fingerprint afterwards.
--
-- What the SP-GAM-003 migrations (20261230000000, 20261231000000) add to
-- existing tables is left out, so only existing data is compared:
--   * new columns: points_ledger.clique and .economy (false on every earlier
--     row), qualifications.basis ('goals' on every earlier row),
--     reward_settings.unified_economy and .original_posts_in_pool (false),
--     point_rules.clique_points, .label and .display_order;
--   * new rows: the gam2-v1 point rules and the profile_scores switch;
--   * reward_settings.rule_version moves to gam2-v1 (with updated_at and
--     updated_by): that change is the release, and is checked separately.
-- Tables the release creates appear only in the second run.
--
-- Members' activity between the two runs changes activity tables (rate
-- limits, views, new points): run both inside the quiet release window.
select t.table_schema || '.' || t.table_name as table_name,
       (xpath('/row/n/text()', query_to_xml(
          format('select count(*) as n from %I.%I x %s', t.table_schema, t.table_name, f.row_filter),
          false, true, '')))[1]::text::bigint as row_count,
       (xpath('/row/h/text()', query_to_xml(
          format($q$select md5(coalesce(string_agg(r, ',' order by r), '')) as h
                    from (select md5((to_jsonb(x) - %L::text[])::text) as r from %I.%I x %s) s$q$,
                 f.new_columns, t.table_schema, t.table_name, f.row_filter),
          false, true, '')))[1]::text as fingerprint
from information_schema.tables t
cross join lateral (
  select
    case t.table_schema || '.' || t.table_name
      when 'sim.points_ledger' then '{clique,economy}'
      when 'sim.qualifications' then '{basis}'
      when 'sim.reward_settings' then '{unified_economy,original_posts_in_pool,rule_version,updated_at,updated_by}'
      when 'sim.point_rules' then '{clique_points,label,display_order}'
      else '{}'
    end as new_columns,
    case t.table_schema || '.' || t.table_name
      when 'sim.point_rules' then $w$where x.version <> 'gam2-v1'$w$
      when 'ops.feature_switches' then $w$where x.feature <> 'profile_scores'$w$
      else ''
    end as row_filter
) f
where t.table_schema in ('sim', 'ops') and t.table_type = 'BASE TABLE'
order by 1;
