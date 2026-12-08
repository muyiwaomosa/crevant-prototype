-- Member publishing: read-only check of member Production before any change (founder, SQL Editor of brfdqkondnnzsguailcc).
-- One select; it only reads. Send the whole result to Claude.
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'switches', (select pg_catalog.jsonb_object_agg(f.feature, f.enabled order by f.feature) from ops.feature_switches f
               where f.feature in ('video_posts', 'video_playback', 'profile_covers', 'post_viewer_counts', 'reading_sessions',
                                   'progression', 'clique_loyalty', 'content_classification', 'creator_profiles')),
  'media_settings', (select pg_catalog.to_jsonb(s) - 'id' from ops.media_settings s where s.id),
  'photos_open_to_members', (select s.photos_enabled and s.photo_storage_cap_bytes is not null and s.photos_audience = 'members'
                             from ops.media_settings s where s.id),
  'videos_open', ops.videos_open(),
  'processing_checks_last_7_days', (select pg_catalog.jsonb_build_object('passed_under_1s', count(*) filter (where e.ok and e.ms < 1000), 'total', count(*), 'latest', max(e.occurred_at))
                                    from ops.media_admin_events e where e.action = 'processing_check' and e.occurred_at > pg_catalog.now() - interval '7 days'),
  'recent_media_admin_events', (select pg_catalog.jsonb_agg(x order by x.occurred_at desc) from (
                                  select e.occurred_at, e.action, e.detail from ops.media_admin_events e
                                  where e.action <> 'processing_check' order by e.occurred_at desc limit 8) x),
  'cleanup_runs', (select pg_catalog.jsonb_build_object('scheduled_last_24h', count(*) filter (where r.source = 'scheduled' and r.finished_at > pg_catalog.now() - interval '24 hours'),
                                                        'latest', max(r.finished_at), 'failed_last_24h', coalesce(sum(r.failed) filter (where r.finished_at > pg_catalog.now() - interval '24 hours'), 0))
                   from ops.media_drain_runs r),
  'cron_jobs', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('name', j.jobname, 'schedule', j.schedule, 'active', j.active) order by j.jobname) from cron.job j),
  'storage', (select pg_catalog.jsonb_object_agg(b.bucket_id, pg_catalog.jsonb_build_object('files', b.n, 'mb', round(b.bytes / 1048576.0, 1)))
              from (select o.bucket_id, count(*) n, coalesce(sum((o.metadata->>'size')::bigint), 0) bytes from storage.objects o group by o.bucket_id) b),
  'buckets', (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', b.id, 'public', b.public, 'file_size_limit', b.file_size_limit, 'types', b.allowed_mime_types) order by b.id) from storage.buckets b),
  'media_posts', (select pg_catalog.jsonb_build_object('photo', count(*) filter (where p.media_kind = 'photo'), 'video', count(*) filter (where p.media_kind = 'video'),
                                                       'text', count(*) filter (where p.media_kind is null))
                  from social.posts p where p.deleted_at is null),
  'covers_set', (select count(*) from social.profile_covers),
  'avatars_set', (select count(*) from social.avatars),
  'active_members', (select count(*) from ops.member_access a where ops.member_access_active(a.user_id)),
  'registration_paused', (select s.paused from ops.registration_settings s),
  'sample_queue_paused', (select p.paused from ops.sample_publishing p)
)) as member_publishing_state;
