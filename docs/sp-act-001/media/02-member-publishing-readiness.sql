-- Genuine member publishing: read-only readiness counts on member Production (founder, SQL Editor), run before and
-- after the photo settings change. Counts only;
-- no names or addresses. Every active member publishes text, photo and video under the same rules; a member
-- without an adult confirmation or the current documents is asked once in the app before publishing.
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'active_members', (select count(*) from ops.member_access a where ops.member_access_active(a.user_id)),
  'active_non_founder', (select count(*) from ops.member_access a where ops.member_access_active(a.user_id) and a.cohort <> 'founder'),
  'can_publish_now', (select count(*) from ops.member_access a join public.profiles p on p.id = a.user_id
                      where ops.member_access_active(a.user_id) and a.cohort <> 'founder'
                        and p.username is not null and p.display_name is not null
                        and exists (select 1 from ops.age_attestations x where x.user_id = a.user_id)
                        and not ops.policies_outstanding(a.user_id)),
  'asked_for_adult_confirmation', (select count(*) from ops.member_access a where ops.member_access_active(a.user_id) and a.cohort <> 'founder'
                                     and not exists (select 1 from ops.age_attestations x where x.user_id = a.user_id)),
  'asked_for_current_documents', (select count(*) from ops.member_access a where ops.member_access_active(a.user_id) and a.cohort <> 'founder'
                                    and ops.policies_outstanding(a.user_id)),
  'posts_by_non_founders_30_days', (select pg_catalog.jsonb_build_object(
                                      'text', count(*) filter (where s.media_kind is null), 'photo', count(*) filter (where s.media_kind = 'photo'),
                                      'video', count(*) filter (where s.media_kind = 'video'))
                                    from social.posts s join ops.member_access a on a.user_id = s.author_id
                                    where a.cohort <> 'founder' and s.created_at > pg_catalog.now() - interval '30 days'),
  'egress_review_gb', (select s.egress_review_gb from ops.media_settings s where s.id),
  'egress_pause_gb', (select s.egress_pause_gb from ops.media_settings s where s.id),
  'photo_cap_gb', (select round(s.photo_storage_cap_bytes / 1073741824.0, 2) from ops.media_settings s where s.id),
  'photo_used_mb', (select round(ops.photo_storage_used() / 1048576.0, 1)),
  'photos_enabled', (select s.photos_enabled from ops.media_settings s where s.id),
  'photos_audience', (select s.photos_audience from ops.media_settings s where s.id),
  'recent_processing_checks_passed', (select count(*) from (select e.ok, e.ms from ops.media_admin_events e
                                        where e.action = 'processing_check' and e.occurred_at > pg_catalog.now() - interval '7 days'
                                        order by e.occurred_at desc, e.id desc limit 6) c where c.ok and c.ms < 1000),
  'last_settings_change', (select e.detail || ' at ' || e.occurred_at::text from ops.media_admin_events e
                           where e.action = 'settings_changed' order by e.occurred_at desc, e.id desc limit 1)
)) as member_publishing_readiness;
