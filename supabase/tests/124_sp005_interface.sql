-- Staging-safe, read-only: SP-PRODUCT-005 interface foundations (20270129000000).
--   * reaction_identity, profile_reactions and activity_feed exist (on or off is the founder's decision: reported,
--     not required) and app_features names them, keeping every switch it named before;
--   * the member functions are owner-run, with an empty search path, for members only, and refuse while their switch is
--     off (checked in the local test); the reads are stable and write nothing;
--   * the read state tables have row level security and no member or anonymous privilege, and only the two mark
--     functions write them; the item key is not callable by members;
--   * nothing here reads or writes points, rewards, sessions, awards, balances or ledgers.
-- Catalog reads only. Skipped until 20270129000000 is applied.

\set ON_ERROR_STOP on
select to_regclass('social.activity_read') is not null as sp005_interface_applied \gset
\if :sp005_interface_applied

do $$
declare
  bad text[] := '{}';
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  w text;
  f regprocedure;
  t regclass;
  r text;
  src text;
begin
  foreach w in array array['reaction_identity', 'profile_reactions', 'activity_feed', 'video_autoplay', 'live_camera', 'mentions', 'reactions', 'activity_centre', 'ads'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  foreach w in array array['reaction_identity', 'profile_reactions', 'activity_feed'] loop
    if not exists (select 1 from ops.feature_switches where feature = w) then
      bad := bad || format('the %s switch is missing', w);
    end if;
  end loop;
  foreach f in array array['public.app_member_posts_kind_page(uuid, text, timestamptz, uuid, integer)'::regprocedure,
                           'public.app_member_post_counts(uuid)'::regprocedure,
                           'public.app_activity_feed(timestamptz, integer)'::regprocedure,
                           'public.app_mark_activity_read(text[])'::regprocedure,
                           'public.app_mark_all_activity_read()'::regprocedure] loop
    if not (select prosecdef and coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f)
       or not has_function_privilege('authenticated', f, 'EXECUTE')
       or has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('%s is not an owner-run function with an empty search path for members only', f);
    end if;
    src := (select prosrc from pg_proc where oid = f);
    if src ~* '\msim\.' or src ~* 'ledger|loyalty_|points_|reward' then
      bad := bad || format('%s reads or writes the economy', f);
    end if;
    if f in ('public.app_member_posts_kind_page(uuid, text, timestamptz, uuid, integer)'::regprocedure,
             'public.app_member_post_counts(uuid)'::regprocedure,
             'public.app_activity_feed(timestamptz, integer)'::regprocedure) then
      if (select provolatile from pg_proc where oid = f) <> 's' or src ~* '(insert\s+into|update\s+\S+\s+set|delete\s+from)\s' then
        bad := bad || format('%s is not a stable read', f);
      end if;
    elsif src ~* '(insert\s+into|delete\s+from)\s+(?!social\.activity_(item_reads|read)\M)' then
      bad := bad || format('%s writes outside the Activity read state', f);
    end if;
    if position('ops.feature_on(' in src) = 0 then
      bad := bad || format('%s is not switch-gated', f);
    end if;
  end loop;
  foreach t in array array['social.activity_read'::regclass, 'social.activity_item_reads'::regclass] loop
    if not (select relrowsecurity from pg_class where oid = t) then
      bad := bad || format('%s has no row level security', t);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT') or has_table_privilege(r, t, 'INSERT')
         or has_table_privilege(r, t, 'UPDATE') or has_table_privilege(r, t, 'DELETE') then
        bad := bad || format('%s has a privilege on %s', r, t);
      end if;
    end loop;
  end loop;
  if has_function_privilege('authenticated', 'social.activity_item_key(text, timestamptz, uuid, uuid, uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'social.activity_item_key(text, timestamptz, uuid, uuid, uuid)', 'EXECUTE') then
    bad := bad || 'members can call social.activity_item_key'::text;
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_features()'::regprocedure,
                        'public.app_member_posts_kind_page(uuid, text, timestamptz, uuid, integer)'::regprocedure,
                        'public.app_member_post_counts(uuid)'::regprocedure,
                        'public.app_activity_feed(timestamptz, integer)'::regprocedure,
                        'public.app_mark_activity_read(text[])'::regprocedure,
                        'public.app_mark_all_activity_read()'::regprocedure)
      -- Premium redesign v8 (20270131300000): Activity's "New posts" read, gated like app_activity_feed (checked in 146).
      and p.oid is distinct from to_regprocedure('public.app_activity_new_posts(timestamptz, integer)')
      and p.prosrc ~ '''(reaction_identity|profile_reactions|activity_feed)''') then
    bad := bad || 'another function reads an SP-PRODUCT-005 interface switch'::text;
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_activity_feed(timestamptz, integer)'::regprocedure,
                        'public.app_mark_activity_read(text[])'::regprocedure,
                        'public.app_mark_all_activity_read()'::regprocedure)
      -- Premium redesign v8 (20270131300000): Activity's "New posts" reads the same read state to mark items unread,
      -- and writes nothing (checked in 146).
      and p.oid is distinct from to_regprocedure('public.app_activity_new_posts(timestamptz, integer)')
      -- Phone notifications (20270131990000): the worker's claim leaves out what was already read, and writes no read
      -- state (checked in 158).
      and p.oid is distinct from to_regprocedure('public.svc_push_claim(text, integer)')
      and p.oid is distinct from to_regprocedure('ops.push_item_ok(uuid, text, timestamptz, uuid, uuid, uuid)')
      and p.prosrc ~ 'social\.activity_(item_reads|read)\M') then
    bad := bad || 'another function uses the Activity read state'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-005 interface: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-005 interface: reaction_identity %, profile_reactions %, activity_feed %, named by app_features with every earlier switch; member functions owner-run, gated and away from the economy; read state closed (% members marked all read, % items read)',
    case when ops.feature_on('reaction_identity') then 'on' else 'off' end,
    case when ops.feature_on('profile_reactions') then 'on' else 'off' end,
    case when ops.feature_on('activity_feed') then 'on' else 'off' end,
    (select count(*) from social.activity_read), (select count(*) from social.activity_item_reads);
end $$;

\else
\echo 'SKIP: 124_sp005_interface.sql (20270129000000 not applied)'
\endif
