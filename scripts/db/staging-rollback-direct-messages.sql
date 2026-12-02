-- Staging only: undoes 20261231930000 (UX-42 direct messages, built behind
-- the direct_messages switch). Never run it against a Production project.
-- Tested locally by scripts/db/rollback-direct-messages-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-direct-messages.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING DIRECT MESSAGES' -f ...
--
-- Removes the Realtime read policy (where it exists), the sixteen member and
-- moderator functions, the trigger on ops.content_reports, the msg schema
-- with its tables and helpers, and the direct_messages switch; takes
-- direct_messages, the 'message' report target, the 'message' moderation
-- target and the 'viewed_message_report' action out of their check lists
-- (every other name kept as it is); and removes the migration record.
--
-- Refuses, changing nothing, if the record or the objects are missing, a
-- later migration is recorded, the switch is on or was ever changed (its
-- history is kept), or anything was stored under it: a message,
-- conversation, setting or report context, a message report, or a
-- moderation log entry about a message. Messages are never erased by a
-- rollback.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

select set_config('crevant.rollback_mode', :'mode', true) as mode,
       set_config('crevant.rollback_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
begin
  if current_setting('crevant.rollback_mode') not in ('check', 'apply') then
    raise exception 'mode must be check or apply';
  end if;
  if current_setting('crevant.rollback_mode') = 'apply'
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING DIRECT MESSAGES' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING DIRECT MESSAGES';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261231930000')
     or to_regclass('ops.feature_switches') is null
     or not exists (select 1 from ops.feature_switches where feature = 'direct_messages')
     or to_regnamespace('msg') is null
     or to_regclass('msg.messages') is null or to_regclass('msg.conversations') is null or to_regclass('msg.participants') is null
     or to_regclass('msg.settings') is null or to_regclass('msg.hidden_messages') is null or to_regclass('msg.report_context') is null
     or to_regprocedure('public.app_dm_send(uuid, text, uuid)') is null
     or to_regprocedure('public.app_mod_message_report(uuid)') is null
     or not exists (select 1 from pg_trigger where tgrelid = 'ops.content_reports'::regclass and tgname = 'message_report_data_purged') then
    raise exception 'refused: expected objects are missing (20261231930000 direct messages), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261231930000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if coalesce((select enabled from ops.feature_switches where feature = 'direct_messages'), false)
     or exists (select 1 from ops.feature_switch_events where feature = 'direct_messages') then
    raise exception 'refused, nothing changed: the direct_messages switch was changed (its history is kept)';
  end if;
  if exists (select 1 from msg.messages) or exists (select 1 from msg.conversations) or exists (select 1 from msg.settings)
     or exists (select 1 from msg.report_context) or exists (select 1 from msg.participants) or exists (select 1 from msg.hidden_messages)
     or exists (select 1 from ops.content_reports where target_type = 'message')
     or exists (select 1 from ops.moderation_actions where target_type = 'message' or action = 'viewed_message_report') then
    raise exception 'refused, nothing changed: messages, settings, message reports or moderation records exist (they are kept)';
  end if;
end $$;

lock table ops.feature_switches in share row exclusive mode;
lock table ops.content_reports in share row exclusive mode;
lock table ops.moderation_actions in share row exclusive mode;

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "dm: members receive their own signals" on realtime.messages';
  end if;
end $$;
drop function public.app_dm_state();
drop function public.app_dm_can_listen(text);
drop function public.app_dm_inbox(text, timestamptz, integer);
drop function public.app_dm_thread(uuid, timestamptz, timestamptz, integer);
drop function public.app_dm_send(uuid, text, uuid);
drop function public.app_dm_accept(uuid);
drop function public.app_dm_decline(uuid);
drop function public.app_dm_mark_read(uuid);
drop function public.app_dm_mute(uuid, boolean);
drop function public.app_dm_delete_for_me(uuid);
drop function public.app_dm_clear(uuid);
drop function public.app_dm_unsend(uuid);
drop function public.app_dm_set_who(text);
drop function public.app_dm_report(uuid, text, text);
drop function public.app_mod_message_report(uuid);
drop function public.app_mod_remove_message(uuid, text);
drop trigger message_report_data_purged on ops.content_reports;
drop function msg.report_data_purged();
drop function msg.member_export(uuid);
drop function msg.purge_expired();
drop function msg.signal(uuid[], uuid);
drop function msg.open_conversation(uuid, uuid);
drop function msg.require_on();
drop table msg.report_context;
drop table msg.hidden_messages;
drop table msg.messages;
drop table msg.participants;
drop table msg.conversations;
drop table msg.settings;
drop schema msg;

-- The switch, and each check list without the added name (every other name kept, in order).
delete from ops.feature_switches where feature = 'direct_messages';
do $$
declare
  r record;
  v_list text[];
begin
  for r in
    select * from (values
      ('ops.feature_switches', 'feature_switches_feature_check', 'feature', 'direct_messages'),
      ('ops.content_reports', 'content_reports_target_type_check', 'target_type', 'message'),
      ('ops.moderation_actions', 'moderation_actions_target_type_check', 'target_type', 'message'),
      ('ops.moderation_actions', 'moderation_actions_action_check', 'action', 'viewed_message_report')) v(tbl, con, col, removed)
  loop
    select array_agg(m[1] order by ord) into v_list
    from pg_catalog.pg_constraint c,
         lateral pg_catalog.regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') with ordinality as x(m, ord)
    where c.conname = r.con and c.conrelid = r.tbl::regclass;
    execute pg_catalog.format('alter table %s drop constraint %I', r.tbl, r.con);
    execute pg_catalog.format('alter table %s add constraint %I check (%I in (%s))', r.tbl, r.con, r.col,
      (select string_agg(pg_catalog.quote_literal(f), ', ' order by o) from unnest(array_remove(v_list, r.removed)) with ordinality u(f, o)));
  end loop;
end $$;

delete from supabase_migrations.schema_migrations where version = '20261231930000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: direct messages (functions, trigger, msg schema, Realtime policy and switch) are removed and the check lists restored; every other record was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
