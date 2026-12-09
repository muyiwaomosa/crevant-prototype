-- SP-ACT-001 opening posts: read-only check. Run it after 07c's last_due_toronto has passed (about 21 hours after 07c),
-- and before step 10. One select; it only reads. Expected: every value true.
-- Before then it is safe to run too: opening_published counts up and all_done reads false until the last post publishes.
with seed as (
  select q.user_id, q.status, q.post_id from ops.sample_post_queue q where q.batch = 'seed-1'
), per_creator as (
  select m.user_id,
         count(*) filter (where s.status = 'published' and p.id is not null and p.deleted_at is null and p.author_id = m.user_id) as published
  from ops.managed_accounts m
  left join seed s on s.user_id = m.user_id
  left join social.posts p on p.id = s.post_id
  where m.kind = 'sample_creator' and m.retired_at is null
  group by m.user_id
)
select pg_catalog.jsonb_pretty(pg_catalog.jsonb_build_object(
  'opening_published', (select count(*) from seed where status = 'published'),
  'all_done', (select count(*) from per_creator where published = 6) = 22 and (select count(*) from per_creator) = 22,
  'remaining_1980_approved', (select count(*) from ops.sample_post_queue q where q.batch is distinct from 'seed-1' and q.status = 'approved') = 1980,
  'remaining_dates_unchanged', (select pg_catalog.md5(pg_catalog.string_agg(q.content_key || '=' || pg_catalog.to_char(q.scheduled_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS'), ',' order by q.content_key collate "C"))
                                from ops.sample_post_queue q where q.batch is distinct from 'seed-1') = '06b44050b9e2fec08631df6acce6b040',
  'zero_failures', not exists (select 1 from ops.sample_post_queue q where q.status = 'failed')
                   and not exists (select 1 from ops.sample_publish_log l where l.outcome = 'failed'),
  'one_post_per_row', (select count(*) from social.posts p join seed s on s.post_id = p.id) = (select count(*) from seed where status = 'published')
                      and (select count(*) from social.posts p join ops.managed_accounts m on m.user_id = p.author_id where m.kind = 'sample_creator')
                          = (select count(*) from ops.sample_post_queue q where q.status = 'published'),
  'sample_creators_visible_and_disclosed', (select count(*) from social.visible_members v join ops.managed_accounts m on m.user_id = v.id
                                            where m.kind = 'sample_creator' and m.retired_at is null) = 22,
  'sample_not_members', not exists (select 1 from ops.member_access a join ops.managed_accounts m on m.user_id = a.user_id),
  'queue_running', not (select p.paused from ops.sample_publishing p),
  'registration_still_paused', (select s.paused from ops.registration_settings s)
)) as opening_posts_check;
