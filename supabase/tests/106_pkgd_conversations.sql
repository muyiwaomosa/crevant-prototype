-- Staging-safe, read-only: SP-PRODUCT-003 v3.1 Package D (20270127200000), enhanced conversations.
--   * the conversations switch exists (on or off is the founder's decision: reported, not required) and app_features
--     names it;
--   * the six conversation tables have row level security and no member or anonymous privilege;
--   * the nine member functions are owner-run with an empty search path, not callable anonymously, and write nothing
--     to the economy; every write is switch-gated; comments are still written through app_add_comment; sharing a
--     comment goes through app_create_reaction; the helpers are closed;
--   * every reply is on the same post as its parent and its thread, and every pin is a first comment on its own post.
-- Catalog reads and counts only. Skipped until 20270127200000 is applied.

\set ON_ERROR_STOP on
select to_regclass('social.comment_replies') is not null as pkgd_applied \gset
\if :pkgd_applied

do $$
declare
  bad text[] := '{}';
  r text;
  t regclass;
  f regprocedure;
begin
  if not exists (select 1 from ops.feature_switches where feature = 'conversations') then
    bad := bad || 'the conversations switch is missing'::text;
  end if;
  if position('''conversations''' in pg_get_functiondef('public.app_features()'::regprocedure)) = 0 then
    bad := bad || 'app_features does not name conversations'::text;
  end if;
  foreach t in array array['social.comment_replies'::regclass, 'social.conversation_prefs'::regclass, 'social.conversation_reads'::regclass,
                           'social.comment_pins'::regclass, 'social.comment_moderation'::regclass, 'social.comment_shares'::regclass] loop
    if not (select relrowsecurity from pg_class where oid = t) then
      bad := bad || format('%s has no row level security', t);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT') or has_table_privilege(r, t, 'INSERT') or has_table_privilege(r, t, 'UPDATE') or has_table_privilege(r, t, 'DELETE') then
        bad := bad || format('%s has a privilege on %s', r, t);
      end if;
    end loop;
  end loop;
  foreach f in array array['public.app_conversation(uuid)'::regprocedure, 'public.app_add_conversation_comment(uuid, text, uuid, uuid)'::regprocedure,
                           'public.app_set_conversation_state(uuid, text)'::regprocedure, 'public.app_mark_conversation_read(uuid)'::regprocedure,
                           'public.app_pin_comment(uuid, boolean)'::regprocedure, 'public.app_hide_comment(uuid, boolean)'::regprocedure,
                           'public.app_my_conversations(integer)'::regprocedure, 'public.app_create_comment_reaction(uuid, text, uuid, uuid, text)'::regprocedure,
                           'public.app_take_comments(uuid[])'::regprocedure] loop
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
  foreach f in array array['public.app_add_conversation_comment(uuid, text, uuid, uuid)'::regprocedure,
                           'public.app_set_conversation_state(uuid, text)'::regprocedure, 'public.app_mark_conversation_read(uuid)'::regprocedure,
                           'public.app_pin_comment(uuid, boolean)'::regprocedure, 'public.app_hide_comment(uuid, boolean)'::regprocedure,
                           'public.app_create_comment_reaction(uuid, text, uuid, uuid, text)'::regprocedure] loop
    if position('ops.feature_on(''conversations'')' in pg_get_functiondef(f)) = 0 then
      bad := bad || format('%s is not switch-gated', f);
    end if;
  end loop;
  if position('public.app_add_comment(' in pg_get_functiondef('public.app_add_conversation_comment(uuid, text, uuid, uuid)'::regprocedure)) = 0 then
    bad := bad || 'a conversation comment does not go through app_add_comment'::text;
  end if;
  if position('public.app_create_reaction(' in pg_get_functiondef('public.app_create_comment_reaction(uuid, text, uuid, uuid, text)'::regprocedure)) = 0 then
    bad := bad || 'a shared comment does not go through app_create_reaction'::text;
  end if;
  foreach f in array array['social.comment_hidden(uuid)'::regprocedure, 'social.conversation_state(uuid, uuid)'::regprocedure,
                           'social.conversation_unread(uuid, uuid)'::regprocedure] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        bad := bad || format('%s is callable by %s', f, r);
      end if;
    end loop;
  end loop;
  if exists (select 1 from social.comment_replies x
             join social.comments c on c.id = x.comment_id join social.comments p on p.id = x.parent_id join social.comments t on t.id = x.root_id
             where c.post_id <> x.post_id or p.post_id <> x.post_id or t.post_id <> x.post_id) then
    bad := bad || 'a reply is not on the same post as its parent and thread'::text;
  end if;
  if exists (select 1 from social.comment_pins x join social.comments c on c.id = x.comment_id
             where c.post_id <> x.post_id or exists (select 1 from social.comment_replies y where y.comment_id = x.comment_id)) then
    bad := bad || 'a pin is not a first comment on its own post'::text;
  end if;
  if cardinality(bad) > 0 then
    raise exception 'FAIL: Package D: %', array_to_string(bad, '; ');
  end if;
  raise notice 'PASS: Package D: conversations % and named by app_features; conversation tables closed; member functions owner-run, writes switch-gated, comments through app_add_comment and shared comments through app_create_reaction; nothing writes to the economy (% replies, % pins, % hidden, % shared)',
    case when ops.feature_on('conversations') then 'on' else 'off' end, (select count(*) from social.comment_replies), (select count(*) from social.comment_pins),
    (select count(*) from social.comment_moderation), (select count(*) from social.comment_shares);
end $$;

\else
\echo 'SKIP: 106_pkgd_conversations.sql (20270127200000 not applied)'
\endif
