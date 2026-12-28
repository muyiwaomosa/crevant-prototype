-- Staging only: undoes 20270130400000 (SP-PRODUCT-007H Porcelain Activity, Conversations view). Never run it against a
-- Production project. Tested locally by scripts/db/rollback-sp007-conversations-v2-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp007-conversations-v2.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP007 CONVERSATIONS V2' -f ...
--
-- Puts back public.app_my_conversations exactly as 20270127200000 wrote it and public.app_activity_summary exactly as
-- 20270129400000 wrote it (each with its comment and grants), drops social.conversation_unread_comments and removes the
-- migration record. The migration stored nothing: every member, post, comment, conversation record, Notifications time
-- and switch is kept as it is.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, or another function
-- uses social.conversation_unread_comments.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP007 CONVERSATIONS V2' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP007 CONVERSATIONS V2';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270130400000')
     or to_regprocedure('social.conversation_unread_comments(uuid, uuid)') is null
     or to_regprocedure('public.app_my_conversations(integer)') is null
     or to_regprocedure('public.app_activity_summary()') is null
     or position('conversations_beyond' in pg_get_functiondef('public.app_activity_summary()'::regprocedure)) = 0
     or position('newest_unread_id' in pg_get_functiondef('public.app_my_conversations(integer)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270130400000 SP-PRODUCT-007H conversations v2), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270130400000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('social.conversation_unread_comments(uuid, uuid)'::regprocedure, 'public.app_my_conversations(integer)'::regprocedure,
                        'public.app_activity_summary()'::regprocedure)
      and p.prosrc ~ '\mconversation_unread_comments\M') then
    raise exception 'refused, nothing changed: another function uses an object of 20270130400000';
  end if;
end $$;

-- The member's conversations, exactly as 20270127200000 wrote them.
create or replace function public.app_my_conversations(p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
begin
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
             'post_id', y.id,
             'author', pg_catalog.jsonb_build_object('id', y.author_id, 'username', y.username, 'display_name', y.display_name),
             'excerpt', pg_catalog.left(y.body, 140),
             'last_activity', y.last_activity,
             'unread', social.conversation_unread(v_uid, y.id)) order by y.last_activity desc, y.id)
    from (
      select s.id, s.author_id, p.username, p.display_name, s.body,
             (select pg_catalog.max(c.created_at) from social.comments c where c.post_id = s.id and c.deleted_at is null) as last_activity
      from social.posts s
      join social.visible_members p on p.id = s.author_id
      where s.deleted_at is null
        and s.id in (select c.post_id from social.conversation_prefs c where c.member_id = v_uid and c.state = 'following'
                     union select s2.id from social.posts s2 where s2.author_id = v_uid
                     union select c.post_id from social.comments c where c.author_id = v_uid and c.deleted_at is null)
        and social.conversation_state(v_uid, s.id) = 'following'
        and exists (select 1 from social.comments c where c.post_id = s.id and c.deleted_at is null)
      order by last_activity desc, s.id
      limit p_limit) y), '[]'::jsonb);
end;
$$;
comment on function public.app_my_conversations(integer) is 'Package D (20270127200000): the conversations the member follows that have comments, latest activity first (at most 50): the post, its creator, an excerpt and the unread count.';
revoke all on function public.app_my_conversations(integer) from public, anon;
grant execute on function public.app_my_conversations(integer) to authenticated;

-- The bell's counts, exactly as 20270129400000 wrote them.
create or replace function public.app_activity_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_seen timestamptz;
  v_out jsonb;
begin
  if not ops.feature_on('activity_centre') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  select s.seen_at into v_seen from social.activity_seen s where s.member_id = v_uid;
  v_out := pg_catalog.jsonb_build_object(
    -- At most 100 are counted: the bell shows 99+ beyond that.
    'new', (select pg_catalog.count(*) from social.activity_items(v_uid, null, 100) i where v_seen is null or i.at > v_seen),
    -- 20270127500000: only what Notifications does not list (conversations on other members' posts, not replies to the
    -- member or mentions of them), and only since Notifications was last opened, so each thing counts once and opening
    -- Notifications clears the bell.
    'unread_replies', case when ops.feature_on('conversations') then coalesce((
       select pg_catalog.sum(social.bell_unread_after(v_uid, s.id, v_seen))
       from pg_catalog.jsonb_array_elements(public.app_my_conversations(50)) c
       join social.posts s on s.id = (c ->> 'post_id')::uuid and s.author_id <> v_uid), 0)
       else 0 end);
  -- 20270129400000: the Conversations icon's own count, every unread comment in the conversations the member follows as
  -- Conversations shows them (no author filter, no Notifications cut-off); reading a conversation clears its part.
  if ops.feature_on('conversations') then
    v_out := v_out || pg_catalog.jsonb_build_object('conversations_unread', coalesce((
      select pg_catalog.sum((c ->> 'unread')::bigint) from pg_catalog.jsonb_array_elements(public.app_my_conversations(50)) c), 0));
  end if;
  return v_out;
end;
$$;
comment on function public.app_activity_summary() is 'Package E (20270127300000, corrected 20270127500000; 20270129400000): the bell''s counts, each thing once: notifications since the member last opened Notifications (at most 100 counted), and unread comments since then in followed conversations on other members'' posts that Notifications does not list (while conversations is on). Opening Notifications clears both. While conversations is on, also conversations_unread for the Conversations icon: every unread comment in the conversations the member follows (app_my_conversations), cleared by reading them, not by opening Notifications. Read with the app''s 60 second background refresh. Only while activity_centre is on.';
revoke all on function public.app_activity_summary() from public, anon;
grant execute on function public.app_activity_summary() to authenticated;

drop function social.conversation_unread_comments(uuid, uuid);

delete from supabase_migrations.schema_migrations where version = '20270130400000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: app_my_conversations is as 20270127200000 wrote it and app_activity_summary as 20270129400000 wrote it; social.conversation_unread_comments is gone; nothing recorded was touched, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
