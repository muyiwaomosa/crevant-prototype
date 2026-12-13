-- Staging-safe, read-only: SP-PRODUCT-004 v1.1 B1 recorded @mentions (20270127900000).
--   * the mentions switch exists (on or off is the founder's decision: reported, not required) and app_features names
--     it, keeping every switch it named before;
--   * social.mentions has row level security on, members and visitors reach it only through functions, and its key
--     allows one row per member per item;
--   * both triggers are in place, and every mentions function is owner-run with an empty search path; only
--     app_mention_suggestions is open to members, never to visitors;
--   * nothing about mentions touches points, awards, ledgers or the shadow engine;
--   * no recorded mention names its own author, and no item names more than 10 members.
-- Catalog reads and two counts. Skipped until 20270127900000 is applied.

\set ON_ERROR_STOP on
select coalesce(position('''mentions''' in pg_get_functiondef(to_regprocedure('public.app_features()'))) > 0, false) as sp004_mentions_applied \gset
\if :sp004_mentions_applied

do $$
declare
  bad text[] := '{}';
  d text := pg_get_functiondef('public.app_features()'::regprocedure);
  w text;
  f regprocedure;
begin
  foreach w in array array['mentions', 'profile_grid', 'composer_v2', 'home_own_posts', 'activity_centre', 'ads'] loop
    if position(format('''%s'', ops.feature_on(''%s'')', w, w) in d) = 0 then
      bad := bad || format('app_features does not name %s', w);
    end if;
  end loop;
  if not exists (select 1 from ops.feature_switches where feature = 'mentions') then
    bad := bad || 'the mentions switch is missing'::text;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'social.mentions'::regclass) then
    bad := bad || 'social.mentions has row level security off'::text;
  end if;
  if has_table_privilege('authenticated', 'social.mentions', 'SELECT') or has_table_privilege('anon', 'social.mentions', 'SELECT')
     or has_table_privilege('authenticated', 'social.mentions', 'INSERT') or has_table_privilege('authenticated', 'social.mentions', 'DELETE') then
    bad := bad || 'members or visitors can reach social.mentions directly'::text;
  end if;
  if (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = 'social.mentions'::regclass and c.contype = 'p')
     <> 'PRIMARY KEY (item_kind, item_id, mentioned_id)' then
    bad := bad || 'social.mentions is not keyed one row per member per item'::text;
  end if;
  if (select count(*) from pg_trigger t where t.tgname = 'mentions_record' and not t.tgisinternal
        and t.tgrelid in ('social.posts'::regclass, 'social.comments'::regclass)) <> 2 then
    bad := bad || 'a mentions trigger is missing'::text;
  end if;
  foreach f in array array['ops.mention_handles(text)', 'ops.record_mentions(text, uuid, uuid, text)',
                           'ops.mentions_from_post()', 'ops.mentions_from_comment()',
                           'public.app_mention_suggestions(text, integer)', 'social.activity_items(uuid, timestamptz, integer)']::regprocedure[] loop
    if not (select coalesce(proconfig, '{}') @> array['search_path=""'] from pg_proc where oid = f) then
      bad := bad || format('%s has no empty search path', f);
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') then
      bad := bad || format('visitors can run %s', f);
    end if;
    if has_function_privilege('authenticated', f, 'EXECUTE') <> (f = 'public.app_mention_suggestions(text, integer)'::regprocedure) then
      bad := bad || format('member access to %s is not as intended', f);
    end if;
    if (select prosrc ~* '(sim\.|ledger|points|award|shadow)' from pg_proc where oid = f) then
      bad := bad || format('%s refers to points, awards, ledgers or the shadow engine', f);
    end if;
  end loop;
  if not (select prosecdef from pg_proc where oid = 'ops.record_mentions(text, uuid, uuid, text)'::regprocedure)
     or not (select prosecdef from pg_proc where oid = 'public.app_mention_suggestions(text, integer)'::regprocedure) then
    bad := bad || 'a mentions function is not owner-run'::text;
  end if;
  if exists (select 1 from social.mentions where mentioned_id = author_id) then
    bad := bad || 'a recorded mention names its own author'::text;
  end if;
  if exists (select 1 from social.mentions group by item_kind, item_id having count(*) > 10) then
    bad := bad || 'an item names more than 10 members'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: SP-PRODUCT-004 mentions: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: SP-PRODUCT-004 mentions: switch %, % recorded; table reachable only through functions, one row per member per item, triggers in place, no self mention, at most 10 per item, nothing touches points or ledgers',
    case when ops.feature_on('mentions') then 'on' else 'off' end,
    (select count(*) from social.mentions);
end $$;

\else
\echo 'SKIP: 113_sp004_mentions.sql (20270127900000 not applied)'
\endif
