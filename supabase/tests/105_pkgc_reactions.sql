-- Staging-safe, read-only: SP-PRODUCT-003 v3.1 Package C (20270127100000), reactions.
--   * the reactions switch exists (on or off is the founder's decision: reported, not required) and app_features
--     names it;
--   * social.reactions and social.reaction_settings have row level security and no member or anonymous privilege;
--     one take per member per original (unique index); a take is never on one's own post (check); the attribution is
--     persistent (guard trigger present and enabled) and linked for the pilot simulation (trigger present and enabled);
--   * the five member functions are owner-run with an empty search path, not callable anonymously; adding a take is
--     switch-gated through social.reaction_refusal; the helpers are closed;
--   * no reaction function writes to a live points, loyalty, ledger or payment table;
--   * every take is linked for the pilot simulation with the same attribution, and no take is on a take.
-- Catalog reads and counts only. Skipped until 20270127100000 is applied.

\set ON_ERROR_STOP on
select to_regclass('social.reactions') is not null as pkgc_applied \gset
\if :pkgc_applied

do $$
declare
  bad text[] := '{}';
  r text;
  t regclass;
  f regprocedure;
begin
  if not exists (select 1 from ops.feature_switches where feature = 'reactions') then
    bad := bad || 'the reactions switch is missing'::text;
  end if;
  if position('''reactions''' in pg_get_functiondef('public.app_features()'::regprocedure)) = 0 then
    bad := bad || 'app_features does not name reactions'::text;
  end if;
  foreach t in array array['social.reactions'::regclass, 'social.reaction_settings'::regclass] loop
    if not (select relrowsecurity from pg_class where oid = t) then
      bad := bad || format('%s has no row level security', t);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT') or has_table_privilege(r, t, 'INSERT') or has_table_privilege(r, t, 'UPDATE') or has_table_privilege(r, t, 'DELETE') then
        bad := bad || format('%s has a privilege on %s', r, t);
      end if;
    end loop;
  end loop;
  if not exists (select 1 from pg_indexes where schemaname = 'social' and indexname = 'reactions_one_per_member' and indexdef ~* 'unique') then
    bad := bad || 'one take per member per original is not enforced'::text;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'social.reactions'::regclass and conname = 'reactions_not_own') then
    bad := bad || 'a take on one''s own post is not refused by the table'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'social.reactions'::regclass and tgname = 'reactions_persistent' and tgenabled = 'O') then
    bad := bad || 'the persistent attribution guard is missing or disabled'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'social.reactions'::regclass and tgname = 'reactions_shadow_link' and tgenabled = 'O') then
    bad := bad || 'the pilot simulation link trigger is missing or disabled'::text;
  end if;
  foreach f in array array['public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure, 'public.app_post_reactions(uuid[])'::regprocedure,
                           'public.app_post_takes(uuid, timestamp with time zone, uuid)'::regprocedure, 'public.app_reaction_setting()'::regprocedure,
                           'public.app_set_reaction_setting(text)'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
      bad := bad || format('%s is not owner-run with an empty search path', f);
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is callable anonymously', f);
    end if;
    if pg_get_functiondef(f) ~* '(insert\s+into|update|delete\s+from)\s+sim\.' then
      bad := bad || format('%s writes to the economy', f);
    end if;
  end loop;
  if position('social.reaction_refusal' in pg_get_functiondef('public.app_create_reaction(uuid, text, uuid, uuid, text)'::regprocedure)) = 0
     or position('ops.feature_on(''reactions'')' in pg_get_functiondef('social.reaction_refusal(uuid, uuid)'::regprocedure)) = 0 then
    bad := bad || 'adding a take is not switch-gated'::text;
  end if;
  foreach f in array array['social.reaction_refusal(uuid, uuid)'::regprocedure, 'social.reaction_allowed(uuid, uuid)'::regprocedure,
                           'sim.shadow_link_reaction()'::regprocedure] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        bad := bad || format('%s is callable by %s', f, r);
      end if;
    end loop;
  end loop;
  if exists (select 1 from social.reactions x left join sim.shadow_reaction_links l on l.reaction_post_id = x.post_id
             where l.reaction_post_id is null or l.original_creator_id <> x.original_creator_id) then
    bad := bad || 'a take is not linked for the pilot simulation with its attribution'::text;
  end if;
  if exists (select 1 from social.reactions x join social.reactions y on y.post_id = x.original_post_id) then
    bad := bad || 'a take is on a take'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: Package C: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: Package C: reactions % and named by app_features; reaction tables closed; one take per member per original, never one''s own; attribution persistent and linked for the pilot simulation (% takes); member functions owner-run, adding a take switch-gated; no reaction function writes to the economy',
    ops.feature_on('reactions'), (select count(*) from social.reactions);
end $$;

\else
\echo 'SKIP: 105_pkgc_reactions.sql (20270127100000 not applied)'
\endif
