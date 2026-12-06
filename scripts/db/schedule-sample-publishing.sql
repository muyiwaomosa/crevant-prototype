-- SP-ACT-001 R2.4 (20270120000000): schedules the sample creator publishing
-- worker with pg_cron, every minute. Each run calls
-- ops.publish_due_sample_posts(): due, approved posts of active, unpaused
-- sample creators are published once each (request id), at most 50 a run. It
-- makes no request and reads no key.
--
-- A founder action (docs/sp-act-001/SAMPLE-CREATORS.md section 6), run by
-- hand with psql or in the SQL Editor; not run by any workflow. Installing it
-- publishes nothing by itself: the queue is created paused, and nothing
-- publishes until the founder runs ops.sample_queue_resume. Applying it again
-- replaces the job of the same name (pg_cron keys jobs by name), never adding
-- a second one.
--
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=check -v confirm= -f scripts/db/schedule-sample-publishing.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=apply -v confirm='SCHEDULE SAMPLE PUBLISHING' -f scripts/db/schedule-sample-publishing.sql
--   psql "<url>" -X -q -v ON_ERROR_STOP=1 -v mode=remove -v confirm='UNSCHEDULE SAMPLE PUBLISHING' -f scripts/db/schedule-sample-publishing.sql
--
--   modes: check (one transaction, rolled back), apply, remove.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

-- An unset -v mode or -v confirm stops here with a syntax error, by design.
select set_config('crevant.schedule_mode', :'mode', true) as mode,
       set_config('crevant.schedule_confirm', :'confirm', true) <> '' as confirmation_given;

do $$
declare
  m text := current_setting('crevant.schedule_mode');
begin
  if m not in ('check', 'apply', 'remove') then
    raise exception 'mode must be check, apply or remove';
  end if;
  if m = 'apply' and current_setting('crevant.schedule_confirm') <> 'SCHEDULE SAMPLE PUBLISHING' then
    raise exception 'apply needs the confirmation phrase: SCHEDULE SAMPLE PUBLISHING';
  end if;
  if m = 'remove' and current_setting('crevant.schedule_confirm') <> 'UNSCHEDULE SAMPLE PUBLISHING' then
    raise exception 'remove needs the confirmation phrase: UNSCHEDULE SAMPLE PUBLISHING';
  end if;
  if to_regnamespace('cron') is null then
    raise exception 'refused: pg_cron is not installed here';
  end if;
  if m in ('check', 'apply') and to_regprocedure('ops.publish_due_sample_posts(integer)') is null then
    raise exception 'refused: 20270120000000 (ops.publish_due_sample_posts) is not applied here';
  end if;
end $$;

select case when current_setting('crevant.schedule_mode') in ('check', 'apply')
            then cron.schedule('sample-publishing', '* * * * *', 'select ops.publish_due_sample_posts()')
       end as scheduled;
select case when current_setting('crevant.schedule_mode') = 'remove'
            then cron.unschedule(j.jobid) end as unscheduled
from cron.job j where j.jobname = 'sample-publishing';

-- Exactly one job of that name after apply, none after remove.
do $$
declare
  m text := current_setting('crevant.schedule_mode');
  n integer := (select count(*) from cron.job j where j.jobname = 'sample-publishing');
begin
  if m in ('check', 'apply') and n <> 1 then
    raise exception 'refused: expected one sample-publishing job, found %', n;
  end if;
  if m = 'remove' and n <> 0 then
    raise exception 'refused: the sample-publishing job is still there';
  end if;
end $$;

select current_setting('crevant.schedule_mode') in ('apply', 'remove') as commit_it \gset
\if :commit_it
  commit;
  \echo 'Done: the sample publishing schedule was changed as asked. The queue publishes only while it is resumed (ops.sample_queue_resume).'
\else
  rollback;
  \echo 'Check only: scheduling succeeded inside the transaction and was rolled back. Nothing changed.'
\endif
