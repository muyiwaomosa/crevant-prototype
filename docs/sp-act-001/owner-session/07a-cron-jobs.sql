-- SP-ACT-001 owner session, step 7a: the two pg_cron jobs. The SQL Editor form of
-- scripts/db/schedule-sample-publishing.sql (mode apply), plus the registration funnel retention job (D7, 90 days).
-- Installing publishes nothing: the queue stays paused until step 7b. Running it again replaces each job by name.
begin;
do $$
begin
  if pg_catalog.to_regnamespace('cron') is null then
    raise exception 'STOP: pg_cron is not enabled. Database, Extensions, enable pg_cron, then run this again';
  end if;
  if pg_catalog.to_regprocedure('ops.publish_due_sample_posts(integer)') is null
     or pg_catalog.to_regprocedure('analytics.registration_funnel_retention()') is null then
    raise exception 'STOP: 20270119000000 or 20270121000000 is not applied here';
  end if;
end $$;
select cron.schedule('sample-publishing', '* * * * *', 'select ops.publish_due_sample_posts()') as sample_publishing_job;
select cron.schedule('registration-funnel-retention', '41 4 * * *', 'select analytics.registration_funnel_retention()') as funnel_retention_job;
do $$
begin
  if (select count(*) from cron.job j where j.jobname = 'sample-publishing') <> 1
     or (select count(*) from cron.job j where j.jobname = 'registration-funnel-retention') <> 1 then
    raise exception 'STOP: expected exactly one job of each name';
  end if;
end $$;
commit;

-- Expected: both jobs listed, active true, and the jobs that were there before unchanged.
select j.jobid, j.jobname, j.schedule, j.command, j.active from cron.job j order by j.jobname;
