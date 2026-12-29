-- Undoes 20270131600000 (Splitpost v8.1: a post's colour skin and long-form story). Tested locally by
-- scripts/db/rollback-v81-post-extras-test.sh. Written for Staging; on member Production only by the founder's decision,
-- after a fresh backup (docs/design-v3/PRODUCTION-RELEASE.md): it deletes every saved skin and story.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-v81-post-extras.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE V81 POST EXTRAS' -f ...
--
-- The everyday way back needs no database change: the app before v8.1 never calls these functions, and the v8.1 app
-- with design_v3 off shows none of it. This removes the migration: restores public.app_report exactly as
-- 20270128400000 wrote it (reports keep no story), drops public.app_set_post_extras, public.app_post_extras,
-- social.post_extra_edits and social.post_extras (every skin and story is deleted; every post shows as Auto again), and
-- the migration record. Every member, post, caption, report, edit, ledger row and switch is kept.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, or another function
-- uses one of them.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE V81 POST EXTRAS' then
    raise exception 'apply needs the confirmation phrase: REMOVE V81 POST EXTRAS';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270131600000')
     or to_regclass('social.post_extras') is null
     or to_regclass('social.post_extra_edits') is null
     or to_regprocedure('public.app_set_post_extras(uuid, text, text)') is null
     or to_regprocedure('public.app_post_extras(uuid[])') is null
     or position('social.post_extras' in (select prosrc from pg_proc where oid = 'public.app_report(text, uuid, text, text)'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270131600000 v8.1 post extras), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270131600000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_set_post_extras(uuid, text, text)'::regprocedure, 'public.app_post_extras(uuid[])'::regprocedure,
                        'public.app_report(text, uuid, text, text)'::regprocedure)
      and p.prosrc ~ '(post_extras|post_extra_edits|app_set_post_extras|app_post_extras)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270131600000';
  end if;
end $$;

-- app_report as 20270128400000 wrote it (its grants and comment are kept by create or replace).
create or replace function public.app_report(p_target_type text, p_target_id uuid, p_reason text, p_details text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_member();
  v_details text := nullif(pg_catalog.regexp_replace(coalesce(p_details, ''), '^\s+|\s+$', '', 'g'), '');
  v_owner uuid;
  v_snapshot jsonb;
begin
  perform ops.purge_expired_report_data();
  if p_target_type is null or p_target_type not in ('post', 'profile', 'comment') or p_target_id is null then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_reason is null or p_reason not in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm', 'impersonation', 'other') then
    raise exception 'invalid_reason' using errcode = 'P0001', detail = 'Choose a reason from the list.';
  end if;
  if v_details is not null and char_length(v_details) > 500 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  if v_details is not null and v_details ~ '[\u0001-\u0009\u000B-\u001F\u007F-\u009F]' then
    raise exception 'invalid_text' using errcode = 'P0001';
  end if;

  -- Live content by a current member. A block does not stop a report (20261206000000).
  if p_target_type = 'post' then
    select s.author_id, pg_catalog.jsonb_build_object(
             'body', s.body, 'author_username', a.username, 'author_display_name', a.display_name, 'posted_at', s.created_at)
             -- Photo posts (20261127000000): the photo's paths, held as evidence while this snapshot is kept.
             || coalesce((select pg_catalog.jsonb_build_object('media_kind', m.kind, 'media_full_path', u.full_path,
                                  'media_feed_path', u.feed_path, 'media_description', m.description)
                          from social.post_media m join social.media_uploads u on u.id = m.upload_id
                          where m.post_id = s.id), '{}'::jsonb)
             -- Sequenced takes (20270128400000): every piece in order, the clips' paths held as evidence like a
             -- photo's while this snapshot is kept, and each line of text as written.
             || coalesce((select pg_catalog.jsonb_build_object('segments', pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                                    'position', t.position, 'placement', t.placement, 'at_ms', t.at_ms, 'duration_ms', t.duration_ms,
                                    'body', t.body, 'full_path', u.full_path, 'feed_path', u.feed_path) order by t.position))
                          from social.take_segments t left join social.media_uploads u on u.id = t.upload_id
                          where t.take_id = s.id
                          having count(*) > 0), '{}'::jsonb)
      into v_owner, v_snapshot
    from social.posts s join social.listed_members a on a.id = s.author_id
    where s.id = p_target_id and s.deleted_at is null;
  elsif p_target_type = 'comment' then
    select c.author_id, pg_catalog.jsonb_build_object(
             'body', c.body, 'author_username', a.username, 'author_display_name', a.display_name,
             'post_id', c.post_id, 'commented_at', c.created_at)
      into v_owner, v_snapshot
    from social.comments c
    join social.posts s on s.id = c.post_id and s.deleted_at is null
    join social.listed_members a on a.id = c.author_id
    where c.id = p_target_id and c.deleted_at is null;
  else
    select p.id, pg_catalog.jsonb_build_object(
             'username', p.username, 'display_name', p.display_name,
             'identity', d.identity, 'bio', d.bio, 'follow_reason', d.follow_reason)
      into v_owner, v_snapshot
    from social.listed_members p
    left join social.profile_details d on d.user_id = p.id
    where p.id = p_target_id;
  end if;
  if v_owner is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_owner = v_uid then
    raise exception 'cannot_report_self' using errcode = 'P0001';
  end if;

  -- One open report per member and target; 10 an hour, 30 a day.
  if exists (select 1 from ops.content_reports r where r.reporter_id = v_uid and r.target_type = p_target_type and r.target_id = p_target_id and r.status = 'open') then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
  if (select count(*) from ops.content_reports r where r.reporter_id = v_uid and r.created_at > pg_catalog.now() - interval '1 hour') >= 10
     or (select count(*) from ops.content_reports r where r.reporter_id = v_uid and r.created_at > pg_catalog.now() - interval '1 day') >= 30 then
    raise exception 'rate_limited' using errcode = 'P0001', detail = 'Please slow down and try again later.';
  end if;

  insert into ops.content_reports (reporter_id, target_type, target_id, target_owner_id, reason, priority, details, snapshot)
  values (v_uid, p_target_type, p_target_id, v_owner, p_reason, p_reason in ('violence', 'self_harm'), v_details, v_snapshot)
  on conflict do nothing;
  if not found then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
end;
$$;


drop function public.app_set_post_extras(uuid, text, text);
drop function public.app_post_extras(uuid[]);
drop table social.post_extra_edits;
drop table social.post_extras;

delete from supabase_migrations.schema_migrations where version = '20270131600000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: skins and stories are removed (every post shows as Auto), reports keep captions as before; every member, post, caption, report, edit, ledger row and switch was kept, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
