-- Staging only: undoes 20270128400000 (SP-PRODUCT-004: reports of a sequenced take keep its pieces). Never run it
-- against a Production project. Tested locally by scripts/db/rollback-sp004-take-report-evidence-test.sh.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/staging-rollback-sp004-take-report-evidence.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='REMOVE STAGING SP004 TAKE REPORT EVIDENCE' -f ...
--
-- Puts back public.app_report as 20261206000000 wrote it, public.svc_media_drain_claim as 20270125000000 wrote it and
-- public.app_mod_media_status as 20261127000000 wrote it, and drops public.app_mod_report_segments,
-- ops.snapshot_holds_path and the migration record.
--
-- Refuses, changing nothing, if the record or an object is missing, a later migration is recorded, another function
-- uses an object of this migration, or any kept report snapshot holds a take's pieces: removing the hold would let
-- the drain delete evidence. Wait for retention to erase those snapshots, or keep the migration.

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
     and current_setting('crevant.rollback_confirm') <> 'REMOVE STAGING SP004 TAKE REPORT EVIDENCE' then
    raise exception 'apply needs the confirmation phrase: REMOVE STAGING SP004 TAKE REPORT EVIDENCE';
  end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'refused: no Supabase migration history here (supabase_migrations.schema_migrations)';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270128400000')
     or to_regprocedure('public.app_mod_report_segments(uuid)') is null
     or to_regprocedure('ops.snapshot_holds_path(jsonb, text)') is null
     or position('social.take_segments' in pg_get_functiondef('public.app_report(text, uuid, text, text)'::regprocedure)) = 0
     or position('ops.snapshot_holds_path' in pg_get_functiondef('public.svc_media_drain_claim(integer)'::regprocedure)) = 0
     or position('ops.snapshot_holds_path' in pg_get_functiondef('public.app_mod_media_status()'::regprocedure)) = 0 then
    raise exception 'refused: expected objects are missing (20270128400000 take report evidence), so the database is not in the state this rollback was written for';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20270128400000') then
    raise exception 'refused, nothing changed: a later migration is recorded';
  end if;
  if exists (select 1 from ops.content_reports r where r.snapshot ? 'segments') then
    raise exception 'refused, nothing changed: a kept report snapshot holds a take''s pieces (removing the hold would release evidence)';
  end if;
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and p.oid not in ('public.app_mod_report_segments(uuid)'::regprocedure, 'ops.snapshot_holds_path(jsonb, text)'::regprocedure,
                        'public.svc_media_drain_claim(integer)'::regprocedure, 'public.app_mod_media_status()'::regprocedure)
      and p.prosrc ~ '(snapshot_holds_path|app_mod_report_segments)') then
    raise exception 'refused, nothing changed: another function uses an object of 20270128400000';
  end if;
end $$;

-- Reports, exactly as 20261206000000 wrote app_report.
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


-- The drain, exactly as 20270125000000 wrote it.
create or replace function public.svc_media_drain_claim(p_limit integer default 50)
returns table (id bigint, bucket text, path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
begin
  for u in update social.media_uploads x set status = 'expired', finished_at = pg_catalog.now()
           where x.status in ('pending', 'stored', 'failed') and x.created_at < pg_catalog.now() - interval '24 hours'
             and not exists (select 1 from ops.sample_post_queue q where q.upload_id = x.id and q.status in ('approved', 'failed', 'published') and x.status = 'stored')
           returning x.full_path, x.feed_path, x.kind loop
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.full_path, 'upload never published');
    perform ops.queue_media_deletion(ops.media_bucket(u.kind), u.feed_path, 'upload never published');
  end loop;
  for u in update social.cover_uploads x set status = 'failed', finished_at = pg_catalog.now()
           where x.status = 'pending' and x.created_at < pg_catalog.now() - interval '24 hours'
           returning x.path loop
    perform ops.queue_media_deletion('profile-covers', u.path, 'cover upload never committed');
  end loop;
  delete from social.cover_events e
  where ops.cover_event_expired(e.user_id, e.occurred_at) and not ops.cover_events_held(e.user_id);
  if pg_catalog.to_regclass('storage.objects') is not null then
    execute $q$
      insert into ops.media_deletions (bucket, path, reason)
      select o.bucket_id, o.name, 'no record refers to it'
      from storage.objects o
      where o.created_at < pg_catalog.now() - interval '24 hours'
        and ((o.bucket_id = 'post-photos' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(-feed)?\.jpg$')
             or (o.bucket_id = 'post-videos' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}(\.mp4|-poster\.jpg)$'))
        and not exists (select 1 from social.media_uploads x where x.full_path = o.name or x.feed_path = o.name)
      on conflict (bucket, path) do nothing$q$;
    execute $q$
      insert into ops.media_deletions (bucket, path, reason)
      select o.bucket_id, o.name, 'no cover refers to it'
      from storage.objects o
      where o.created_at < pg_catalog.now() - interval '24 hours'
        and o.bucket_id = 'profile-covers' and o.name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
        and not exists (select 1 from social.profile_covers c where c.path = o.name)
        and not exists (select 1 from social.cover_uploads x where x.path = o.name and x.status = 'pending')
        and not exists (select 1 from ops.sample_identity_media s where s.path = o.name and s.status in ('pending', 'stored', 'applied'))
      on conflict (bucket, path) do nothing$q$;
  end if;
  return query
  with eligible as (
    select q.id from ops.media_deletions q
    where q.deleted_at is null and q.attempts < 8
      and (q.last_attempt_at is null or q.last_attempt_at < pg_catalog.now() - pg_catalog.make_interval(mins => 5 * (2 ^ greatest(q.attempts - 1, 0))::integer))
      and not exists (select 1 from ops.content_reports r
                      where r.snapshot is not null and (r.snapshot->>'media_full_path' = q.path or r.snapshot->>'media_feed_path' = q.path))
      and not exists (select 1 from social.media_uploads x join social.post_media m on m.upload_id = x.id join social.posts s on s.id = m.post_id
                      where (x.full_path = q.path or x.feed_path = q.path) and s.deleted_at is null)
      and not (q.bucket = 'profile-covers' and exists (select 1 from social.profile_covers c where c.path = q.path))
      and not (q.bucket = 'profile-covers' and exists (select 1 from ops.cover_report_holds h join ops.content_reports r on r.id = h.report_id
                                                       where h.path = q.path and (r.data_purged_at is null or r.legal_hold)))
      and not (q.bucket = 'profile-covers' and exists (select 1 from ops.sample_identity_media s where s.path = q.path and s.status in ('pending', 'stored', 'applied')))
    order by q.queued_at, q.id
    limit least(greatest(coalesce(p_limit, 50), 1), 100)
    for update of q skip locked
  )
  update ops.media_deletions d set attempts = d.attempts + 1, last_attempt_at = pg_catalog.now()
  from eligible e where d.id = e.id
  returning d.id, d.bucket, d.path;
end;
$$;


-- The storage panel, exactly as 20261127000000 wrote it.
create or replace function public.app_mod_media_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_moderator();
  s record;
begin
  select * into s from ops.media_settings where id;
  return pg_catalog.jsonb_build_object(
    'photos_enabled', s.photos_enabled,
    'cap_bytes', s.photo_storage_cap_bytes,
    'egress_review_gb', s.egress_review_gb,
    'egress_pause_gb', s.egress_pause_gb,
    'used_bytes', ops.photo_storage_used(),
    'photo_posts', (select count(*) from social.posts p where p.media_kind = 'photo' and p.deleted_at is null),
    'queued', (select count(*) from ops.media_deletions q where q.deleted_at is null),
    'oldest_queued_at', (select min(q.queued_at) from ops.media_deletions q where q.deleted_at is null),
    'failing', (select count(*) from ops.media_deletions q where q.deleted_at is null and q.attempts >= 3),
    'gave_up', (select count(*) from ops.media_deletions q where q.deleted_at is null and q.attempts >= 8),
    'held', (select count(*) from ops.media_deletions q where q.deleted_at is null
             and exists (select 1 from ops.content_reports r where r.snapshot is not null
                         and (r.snapshot->>'media_full_path' = q.path or r.snapshot->>'media_feed_path' = q.path))),
    'held_open_over_30_days', (select count(*) from ops.media_deletions q where q.deleted_at is null
             and exists (select 1 from ops.content_reports r where r.status = 'open' and r.created_at < pg_catalog.now() - interval '30 days'
                         and (r.snapshot->>'media_full_path' = q.path or r.snapshot->>'media_feed_path' = q.path))),
    'last_scheduled_at', (select max(d.finished_at) from ops.media_drain_runs d where d.source = 'scheduled'),
    'last_run_at', (select max(d.finished_at) from ops.media_drain_runs d),
    'last_run_failed', coalesce((select d.failed > 0 from ops.media_drain_runs d order by d.finished_at desc, d.id desc limit 1), false),
    'checks', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('ok', c.ok, 'ms', c.ms, 'at', c.occurred_at) order by c.occurred_at desc)
                        from (select e.ok, e.ms, e.occurred_at from ops.media_admin_events e where e.action = 'processing_check'
                              order by e.occurred_at desc, e.id desc limit 6) c), '[]'::jsonb)
  );
end;
$$;


drop function public.app_mod_report_segments(uuid);
drop function ops.snapshot_holds_path(jsonb, text);

delete from supabase_migrations.schema_migrations where version = '20270128400000';

select current_setting('crevant.rollback_mode') = 'apply' as apply \gset
\if :apply
  commit;
  \echo 'Applied: reports, the drain and the storage panel are as before 20270128400000; the moderators'' pieces reader is removed, and the migration record was removed.'
\else
  rollback;
  \echo 'Check only: every check and the removal succeeded inside the transaction, and all of it was rolled back. Nothing changed.'
\endif
