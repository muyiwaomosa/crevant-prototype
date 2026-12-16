-- Staging-safe, read-only: SP-PRODUCT-004A, recorded @mentions follow deletion, keeping moderation evidence, and
-- suggestions that never reveal who keeps the caller in their Clique (20270128800000).
--   * the deletion and removal triggers are in place and enabled on social.posts and social.comments;
--   * every new function is owner-run with an empty search path and closed to members and visitors, and none of them
--     reaches points, awards, ledgers, the shadow engine or switches;
--   * the retention purge still keeps legal holds and now releases the mentions its erased snapshots held;
--   * app_mention_suggestions ranks only the caller's own Clique first, stays open to members only and gated by the
--     mentions switch;
--   * no mention row remains for a deleted or removed post or comment that no kept report snapshot holds (hidden
--     items keep theirs); held rows are reported as a count only.
-- Catalog reads and counts. Skipped until 20270128800000 is applied.

\set ON_ERROR_STOP on
select to_regprocedure('ops.release_mentions(text, uuid)') is not null as sp004_mention_cleanup_applied \gset
\if :sp004_mention_cleanup_applied

do $$
declare
  bad text[] := '{}';
  f regprocedure;
  t text;
  s text := (select prosrc from pg_proc where oid = 'public.app_mention_suggestions(text, integer)'::regprocedure);
  purge text := (select prosrc from pg_proc where oid = 'ops.purge_expired_report_data(integer)'::regprocedure);
  stale bigint;
  held bigint;
begin
  foreach t in array array['social.posts', 'social.comments'] loop
    if (select count(*) from pg_trigger g where g.tgrelid = t::regclass and not g.tgisinternal and g.tgenabled <> 'D'
          and g.tgfoid = 'ops.mentions_follow_deletion()'::regprocedure
          and g.tgname in ('mentions_follow_deletion', 'mentions_follow_removal')) <> 2 then
      bad := bad || format('a mention deletion trigger on %s is missing or disabled', t);
    end if;
  end loop;
  foreach f in array array['ops.mention_item_held(text, uuid)', 'ops.mention_item_deleted(text, uuid)',
                           'ops.release_mentions(text, uuid)', 'ops.mentions_follow_deletion()']::regprocedure[] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
      bad := bad || format('%s is not owner-run with an empty search path', f);
    end if;
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('members or visitors can run %s', f);
    end if;
    if (select prosrc ~* '(sim\.|ledger|points|award|shadow|feature_switches|app_features)' from pg_proc where oid = f) then
      bad := bad || format('%s refers to points, awards, ledgers, the shadow engine or switches', f);
    end if;
  end loop;
  if purge !~ 'not r\.legal_hold' or position('ops.release_mentions(' in purge) = 0 then
    bad := bad || 'the retention purge does not keep legal holds or does not release the mentions it held'::text;
  end if;
  if position('c.fan_id = v_uid and c.creator_id = v.id' in s) = 0 or position('c.creator_id = v_uid and c.fan_id = v.id' in s) > 0
     or position('ops.feature_on(''mentions'')' in s) = 0 then
    bad := bad || 'app_mention_suggestions does not rank only the caller''s own Clique first behind the mentions switch'::text;
  end if;
  if not has_function_privilege('authenticated', 'public.app_mention_suggestions(text, integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.app_mention_suggestions(text, integer)', 'EXECUTE')
     or not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = 'public.app_mention_suggestions(text, integer)'::regprocedure) then
    bad := bad || 'app_mention_suggestions is not an owner-run function with an empty search path for members only'::text;
  end if;
  select count(*) filter (where ops.mention_item_deleted(m.item_kind, m.item_id) and not ops.mention_item_held(m.item_kind, m.item_id)),
         count(*) filter (where ops.mention_item_deleted(m.item_kind, m.item_id) and ops.mention_item_held(m.item_kind, m.item_id))
  into stale, held
  from social.mentions m;
  if stale > 0 then
    bad := bad || format('%s mention row(s) remain for deleted posts or comments that nothing holds', stale);
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004A mention cleanup: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004A mention cleanup: triggers in place, functions closed and owner-run, purge releases held mentions, suggestions rank only the caller''s own Clique first; no unheld rows of deleted items, % held as evidence', held;
end $$;

\else
\echo 'SKIP: 122_sp004_mention_cleanup.sql (20270128800000 not applied)'
\endif
