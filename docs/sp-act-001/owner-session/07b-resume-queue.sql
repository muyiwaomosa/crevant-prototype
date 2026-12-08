-- SP-ACT-001 owner session, step 7b: start sample publishing (the queue was created paused).
-- Refuses, changing nothing, unless everything before it is in place and nothing is already due.
begin;
do $$
begin
  if ops.required_policies() is distinct from '{"terms":"1.1-interim","privacy":"1.3-interim","standards":"1.0-interim","rewards":"1.4-interim"}'::jsonb then
    raise exception 'STOP: the published policy versions are not required yet (step 2)';
  end if;
  if not exists (select 1 from social.official_account) then
    raise exception 'STOP: the official account is not set up (step 4)';
  end if;
  if (select count(*) from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null) <> 22 then
    raise exception 'STOP: expected 22 active sample creators (step 5)';
  end if;
  if (select count(*) from ops.sample_post_queue q where q.status = 'approved') <> 2112 then
    raise exception 'STOP: expected 2,112 approved posts in the queue (step 6), found %',
      (select count(*) from ops.sample_post_queue q where q.status = 'approved');
  end if;
  if (select count(*) from ops.sample_post_queue q where q.status = 'approved' and q.scheduled_at <= pg_catalog.now()) > 0 then
    raise exception 'STOP: % posts are already due; resuming would publish them at once. Pause here and regenerate the content with a later start date',
      (select count(*) from ops.sample_post_queue q where q.status = 'approved' and q.scheduled_at <= pg_catalog.now());
  end if;
  if pg_catalog.to_regnamespace('cron') is null or not exists (select 1 from cron.job j where j.jobname = 'sample-publishing' and j.active) then
    raise exception 'STOP: the sample-publishing job is not installed (step 7a)';
  end if;
end $$;
select ops.sample_queue_resume('founder', 'SP-ACT-001 simulation: seed posts from 2026-12-09, day 1 on 2026-12-12');
commit;

-- Expected: 22 rows, queue_paused false, publishing_paused false, approved_remaining 96, failed_total 0, buffer_low false.
select s.topic, s.display_label, s.queue_paused, s.publishing_paused, s.approved_remaining, s.failed_total, s.buffer_days, s.buffer_low
from ops.sample_queue_status s order by s.topic;
