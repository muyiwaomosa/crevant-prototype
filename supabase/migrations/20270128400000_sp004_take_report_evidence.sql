-- SP-PRODUCT-004 v1.1 (Staging): reports of a sequenced take keep its pieces as evidence. Founder approval: the
-- clip moderation fix (December 15, 2026), proposed in docs/sp-product-004/TAKES-MODERATION.md. Held from member
-- Production until a separate release approval.
--
-- Before this, a report's snapshot read only social.post_media, so it held none of a sequenced take's pieces
-- (social.take_segments, 20270128300000): moderators could not see the clips or the lines of text, and if the author
-- deleted the take its clips were queued for deletion and removed, because no kept snapshot named them.
--
--   1. ops.snapshot_holds_path: whether a kept report snapshot names a file, as a post's photo or video
--      (media_full_path, media_feed_path, unchanged) or as one of a take's clips (segments). One rule for the drain
--      and for the moderators' storage panel.
--   2. public.app_report: as 20261206000000, and a reported take with pieces also stores them all, in order, with
--      their placement, moment, length, text, and the clips' two paths. Comments, profiles and every other post
--      report exactly as before.
--   3. public.svc_media_drain_claim: as 20270125000000, holding every file a kept snapshot names through
--      ops.snapshot_holds_path, and never deleting a clip of a live take. Retention is unchanged: when a resolved
--      report's snapshot is erased after 90 days (a legal or safety hold keeps it), its clips can be deleted again.
--   4. public.app_mod_media_status: as 20261127000000, counting held clips with held photos and videos.
--   5. public.app_mod_report_segments: moderators read a report's pieces, in order, from the snapshot, also after
--      the take was deleted; post-media signs the clip links (mod-take) as it does for a reported video.
--
-- Nothing about points, ledgers, attribution or the 50/50 split changes. No member-facing function changes.
-- Checked by supabase/tests/118_sp004_take_report_evidence.sql; tested by
-- supabase/tests-local/970_sp004_take_report_evidence.sql. Rollback: scripts/db/staging-rollback-sp004-take-report-evidence.sql
-- (refuses while any kept snapshot holds pieces, so no evidence is released by it).

-- ---------------------------------------------------------------------------
-- 1. One rule for "this report holds this file".

create function ops.snapshot_holds_path(p_snapshot jsonb, p_path text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_snapshot->>'media_full_path' = p_path
      or p_snapshot->>'media_feed_path' = p_path
      or (pg_catalog.jsonb_typeof(p_snapshot->'segments') = 'array'
          and exists (select 1 from pg_catalog.jsonb_array_elements(p_snapshot->'segments') e
                      where e->>'full_path' = p_path or e->>'feed_path' = p_path));
$$;
comment on function ops.snapshot_holds_path(jsonb, text) is 'SP-PRODUCT-004 (20270128400000): whether a report snapshot names a file as evidence: a post''s photo or video, or a clip of a sequenced take. Used by the media drain and the moderators'' storage panel.';
revoke all on function ops.snapshot_holds_path(jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Reports keep a take's pieces.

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


-- ---------------------------------------------------------------------------
-- 3. The drain holds them.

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
                      where r.snapshot is not null and ops.snapshot_holds_path(r.snapshot, q.path))
      and not exists (select 1 from social.media_uploads x join social.post_media m on m.upload_id = x.id join social.posts s on s.id = m.post_id
                      where (x.full_path = q.path or x.feed_path = q.path) and s.deleted_at is null)
      -- Sequenced takes (20270128400000): never a clip of a live take.
      and not exists (select 1 from social.media_uploads x join social.take_segments t on t.upload_id = x.id join social.posts s on s.id = t.take_id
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


-- ---------------------------------------------------------------------------
-- 4. The storage panel counts them.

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
                         and ops.snapshot_holds_path(r.snapshot, q.path))),
    'held_open_over_30_days', (select count(*) from ops.media_deletions q where q.deleted_at is null
             and exists (select 1 from ops.content_reports r where r.status = 'open' and r.created_at < pg_catalog.now() - interval '30 days'
                         and ops.snapshot_holds_path(r.snapshot, q.path))),
    'last_scheduled_at', (select max(d.finished_at) from ops.media_drain_runs d where d.source = 'scheduled'),
    'last_run_at', (select max(d.finished_at) from ops.media_drain_runs d),
    'last_run_failed', coalesce((select d.failed > 0 from ops.media_drain_runs d order by d.finished_at desc, d.id desc limit 1), false),
    'checks', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('ok', c.ok, 'ms', c.ms, 'at', c.occurred_at) order by c.occurred_at desc)
                        from (select e.ok, e.ms, e.occurred_at from ops.media_admin_events e where e.action = 'processing_check'
                              order by e.occurred_at desc, e.id desc limit 6) c), '[]'::jsonb)
  );
end;
$$;


-- ---------------------------------------------------------------------------
-- 5. Moderators see them.

create function public.app_mod_report_segments(p_report uuid)
returns table (piece integer, placement text, at_ms integer, duration_ms integer, body text, full_path text, feed_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := social.current_moderator();
begin
  return query
  select (e->>'position')::integer, e->>'placement', (e->>'at_ms')::integer, (e->>'duration_ms')::integer,
         e->>'body', e->>'full_path', e->>'feed_path'
  from ops.content_reports r
  cross join lateral pg_catalog.jsonb_array_elements(r.snapshot->'segments') e
  where r.id = p_report and pg_catalog.jsonb_typeof(r.snapshot->'segments') = 'array'
  order by (e->>'position')::integer;
end;
$$;
comment on function public.app_mod_report_segments(uuid) is 'SP-PRODUCT-004 (20270128400000): moderators only. The pieces of a reported sequenced take, in order, as the report''s snapshot keeps them (also after the take was deleted); nothing once the snapshot is erased by retention.';
revoke all on function public.app_mod_report_segments(uuid) from public, anon;
grant execute on function public.app_mod_report_segments(uuid) to authenticated;
