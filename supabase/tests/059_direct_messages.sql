-- Staging-safe, read-only: UX-42 direct messages (20261231930000), built
-- behind the direct_messages switch. Catalog reads only; the switch's state is
-- reported, not required (turning it on is the founder's launch decision).
-- No message, conversation or member row is read. Skipped until applied.

\set ON_ERROR_STOP on
select to_regclass('msg.messages') is not null as direct_messages_applied \gset
\if :direct_messages_applied

do $$
declare
  bad text[] := '{}';
  r record;
  f regprocedure;
  src text;
  member_fns text[] := array[
    'public.app_dm_state()', 'public.app_dm_can_listen(text)', 'public.app_dm_inbox(text, timestamptz, integer)',
    'public.app_dm_thread(uuid, timestamptz, timestamptz, integer)', 'public.app_dm_send(uuid, text, uuid)',
    'public.app_dm_accept(uuid)', 'public.app_dm_decline(uuid)', 'public.app_dm_mark_read(uuid)', 'public.app_dm_mute(uuid, boolean)',
    'public.app_dm_delete_for_me(uuid)', 'public.app_dm_clear(uuid)', 'public.app_dm_unsend(uuid)', 'public.app_dm_set_who(text)',
    'public.app_dm_report(uuid, text, text)'];
begin
  -- The switch exists; only the founder function changes it.
  if not exists (select 1 from ops.feature_switches where feature = 'direct_messages') then
    bad := bad || 'the direct_messages switch is missing'::text;
  end if;
  if not exists (select 1 from ops.feature_switches where feature = 'ads') or not exists (select 1 from ops.feature_switches where feature = 'post_viewer_counts') then
    bad := bad || 'the switch list lost an earlier switch'::text;
  end if;

  -- The schema is private: no use by members or visitors, no table privileges, row level security on every table.
  if has_schema_privilege('anon', 'msg', 'USAGE') or has_schema_privilege('authenticated', 'msg', 'USAGE') then
    bad := bad || 'members or visitors can use schema msg'::text;
  end if;
  for r in select c.oid::regclass::text as rel, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'msg' and c.relkind in ('r', 'p', 'v', 'm') loop
    if not r.relrowsecurity then
      bad := bad || (r.rel || ': row level security is off');
    end if;
    if has_table_privilege('anon', r.rel, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_table_privilege('authenticated', r.rel, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       or has_table_privilege('service_role', r.rel, 'SELECT,INSERT,UPDATE,DELETE') then
      bad := bad || (r.rel || ': reachable directly');
    end if;
  end loop;
  if (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'msg' and c.relkind = 'r') <> 6 then
    bad := bad || 'msg does not hold exactly its six tables'::text;
  end if;

  -- Hard exclusions: no trigger of any kind on a messaging table; points, Discover, Home,
  -- advertising and analytics never read messages.
  if exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'msg' and not t.tgisinternal) then
    bad := bad || 'a trigger exists on a messaging table'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where (n.nspname in ('sim', 'ads', 'analytics', 'intent')
                    or (n.nspname = 'public' and (p.proname ~ '^app_(discover|home|feed|ad_|founder_pilot|founder_cohort|founder_engagement|my_points|connection|post_connection|boost)'))
                    or (n.nspname = 'social' and p.proname ~ '(discover|feed|connection|affinity)'))
               and p.prosrc ~ '\mmsg\.') then
    bad := bad || 'a points, Discover, Home, advertising or analytics function reads messages'::text;
  end if;

  -- Server helpers: never callable by members or visitors; the export is the founder's (SQL editor) only.
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'msg' loop
    if has_function_privilege('anon', r.oid, 'EXECUTE') or has_function_privilege('authenticated', r.oid, 'EXECUTE') then
      bad := bad || ('msg.' || r.proname || ': callable by members or visitors');
    end if;
  end loop;
  if has_function_privilege('service_role', 'msg.member_export(uuid)', 'EXECUTE') then
    bad := bad || 'the message export is callable by the service key'::text;
  end if;

  -- Member functions: owner-run, empty search path, members only, never visitors, refused while off.
  foreach f in array member_fns::regprocedure[] loop
    src := (select prosrc from pg_proc where oid = f);
    if not (select prosecdef from pg_proc where oid = f)
       or not ('search_path=""' = any (coalesce((select proconfig from pg_proc where oid = f), '{}'))
               or 'search_path=' = any (coalesce((select proconfig from pg_proc where oid = f), '{}')))
       or has_function_privilege('anon', f, 'EXECUTE') or not has_function_privilege('authenticated', f, 'EXECUTE')
       or position('social.current_member()' in src) = 0 then
      bad := bad || (f::text || ': not owner-run, search path not empty, or not members only');
    end if;
    if f in ('public.app_dm_state()'::regprocedure, 'public.app_dm_can_listen(text)'::regprocedure) then
      if position('ops.feature_on(''direct_messages'')' in src) = 0 then
        bad := bad || (f::text || ': does not read the switch');
      end if;
    elsif position('perform msg.require_on();' in src) = 0 then
      bad := bad || (f::text || ': not refused while the switch is off');
    end if;
  end loop;
  if position('ops.feature_on(''direct_messages'')' in (select prosrc from pg_proc where oid = 'msg.require_on()'::regprocedure)) = 0 then
    bad := bad || 'msg.require_on does not read the switch'::text;
  end if;
  -- Only the caller's own topic.
  if position('p_topic = ''dm:'' || v_uid::text' in (select prosrc from pg_proc where oid = 'public.app_dm_can_listen(text)'::regprocedure)) = 0 then
    bad := bad || 'app_dm_can_listen is not limited to the caller''s own topic'::text;
  end if;

  -- Sending: blocks, suspension, visibility, limits, the setting and the follow rule.
  src := (select prosrc from pg_proc where oid = 'public.app_dm_send(uuid, text, uuid)'::regprocedure);
  if position('social.visible_members' in src) = 0 or position('social.blocks' in src) = 0
     or position('ops.member_standing(v_uid)' in src) = 0 or position('rate_limited' in src) = 0
     or position('f.follower_id = p_to and f.creator_id = v_uid' in src) = 0 or position('msg.settings' in src) = 0
     or position('links_not_allowed' in src) = 0 or position('perform msg.signal(' in src) = 0 then
    bad := bad || 'app_dm_send: a block, standing, visibility, limit, setting or follow rule is missing'::text;
  end if;
  -- Real-time signals carry no content, and members only read through the functions.
  src := (select prosrc from pg_proc where oid = 'msg.signal(uuid[], uuid)'::regprocedure);
  if position('pg_catalog.jsonb_build_object(''conversation_id'', p_conversation)' in src) = 0 or src ~* 'body|text\M.*from msg' then
    bad := bad || 'msg.signal: the signal is not content-free'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname in ('public', 'msg') and p.oid <> 'msg.signal(uuid[], uuid)'::regprocedure and p.prosrc ~ 'realtime\.send') then
    bad := bad || 'a function other than msg.signal sends to Realtime'::text;
  end if;
  if to_regclass('realtime.messages') is not null then
    if (select count(*) from pg_policies where schemaname = 'realtime' and tablename = 'messages' and policyname = 'dm: members receive their own signals'
          and cmd = 'SELECT' and roles = array['authenticated']::name[] and qual ~ 'app_dm_can_listen') <> 1 then
      bad := bad || 'the Realtime policy for message signals is missing or changed'::text;
    end if;
    if exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd in ('INSERT', 'ALL')
               and (coalesce(qual, '') || coalesce(with_check, '')) ~ 'dm') then
      bad := bad || 'members can broadcast on message topics'::text;
    end if;
  end if;

  -- Reports: the existing queue; no text in the report row; moderators' openings logged; data purge reaches the context.
  if pg_get_constraintdef((select oid from pg_constraint where conname = 'content_reports_target_type_check' and conrelid = 'ops.content_reports'::regclass)) !~ '''message'''
     or pg_get_constraintdef((select oid from pg_constraint where conname = 'moderation_actions_action_check' and conrelid = 'ops.moderation_actions'::regclass)) !~ '''viewed_message_report''' then
    bad := bad || 'reports or the moderation log do not accept messages'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_dm_report(uuid, text, text)'::regprocedure);
  if position('jsonb_build_object(''kind'', ''message'', ''sent_at'', m.created_at)' in src) = 0 or position('limit 11' in src) = 0 then
    bad := bad || 'app_dm_report: the report row may hold message text, or the context is not limited to 10 earlier messages'::text;
  end if;
  src := (select prosrc from pg_proc where oid = 'public.app_mod_message_report(uuid)'::regprocedure);
  if position('social.current_moderator()' in src) = 0 or position('''viewed_message_report''' in src) = 0 then
    bad := bad || 'app_mod_message_report: not moderators only, or an opening is not logged'::text;
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'ops.content_reports'::regclass and tgname = 'message_report_data_purged' and tgenabled <> 'D') then
    bad := bad || 'erasing a message report''s data does not erase its context'::text;
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and (p.proname like 'app\_founder\_%' or p.proname like 'app\_mod\_%')
               and p.proname not in ('app_mod_message_report', 'app_mod_remove_message') and p.prosrc ~ '\mmsg\.') then
    bad := bad || 'a founder or moderator function other than the two message report functions reads messages'::text;
  end if;

  -- Deletion: the member's messages, settings and participation go with the account.
  for r in select * from (values ('msg.messages', 'sender_id', 'c'), ('msg.participants', 'member_id', 'c'), ('msg.settings', 'member_id', 'c'),
                                 ('msg.hidden_messages', 'member_id', 'c'), ('msg.conversations', 'member_lo', 'n'), ('msg.conversations', 'member_hi', 'n')) v(rel, col, action) loop
    if not exists (select 1 from pg_constraint k
                   where k.conrelid = r.rel::regclass and k.contype = 'f' and k.confrelid = 'auth.users'::regclass and k.confdeltype = r.action
                     and k.conkey = array[(select attnum from pg_attribute where attrelid = r.rel::regclass and attname = r.col)]) then
      bad := bad || (r.rel || '.' || r.col || ': not removed with the account');
    end if;
  end loop;

  if cardinality(bad) > 0 then
    raise exception 'FAIL: direct messages: %', bad;
  end if;
  raise notice 'PASS: direct messages: private schema with row level security, members only through owner-run functions refused while the switch is off; blocks, suspension and limits on send; content-free real-time signals to the member''s own topic; reports in the existing queue with logged openings; removed with the account; no trigger on messages and no points, Discover, advertising or analytics function reads them';
end $$;

-- Reported, never failed: whether messaging is on (the founder's launch decision).
do $$
begin
  raise notice 'INFO: direct messages: the direct_messages switch is %',
    case when (select enabled from ops.feature_switches where feature = 'direct_messages') then 'ON' else 'off' end;
end $$;

\endif
