-- Phone notifications (docs/PUSH-NOTIFICATIONS.md): schedules the push-notifications worker every minute with pg_cron
-- and the synchronous http extension, the same way the photo cleanup is scheduled
-- (scripts/db/members-schedule-media-drain.sql): the key is read from Supabase Vault at each run (never stored in this
-- file, the repository, GitHub or Vercel, and never printed), the request is made inside the cron run (nothing queued in a
-- table; pg_net is refused), 20 second limit, anything but HTTP 200 recorded as a failed run with a short message.
--
-- GUARDED BY THE SWITCH: every run first reads ops.feature_switches and returns at once, with no request at all, while
-- push_notifications is off (it is created off). So scheduling it changes nothing until the founder turns the switch on,
-- and turning the switch off stops everything within a minute.
--
-- Run by hand with psql by the founder, one project at a time, and only after:
--   1. the push-notifications Edge Function is deployed there with its secrets (node scripts/push-keys.mjs makes them);
--   2. the same PUSH_WORKER_KEY value is stored in Vault under the name push_worker_key.
-- Not run by any workflow.
--
--   psql "<url>" -X -v ON_ERROR_STOP=1 -v mode=check -v confirm= \
--     -v worker_url='https://brfdqkondnnzsguailcc.supabase.co/functions/v1/push-notifications/run' -f scripts/db/schedule-push-notifications.sql
--
--   modes: check (one transaction, rolled back), apply (phrase SCHEDULE THE NOTIFICATIONS WORKER), remove (phrase
--   UNSCHEDULE THE NOTIFICATIONS WORKER). worker_url has no default: name the project you mean.

\set ON_ERROR_STOP on
\pset footer off

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

-- An unset -v mode or -v confirm stops here with a syntax error, by design.
select set_config('crevant.schedule_mode', :'mode', true) as mode,
       set_config('crevant.schedule_confirm', :'confirm', true) <> '' as confirmation_given,
       set_config('crevant.worker_url', :'worker_url', true) <> '' as url_given;

do $$
declare
  m text := current_setting('crevant.schedule_mode');
  u text := current_setting('crevant.worker_url');
  other boolean;
begin
  if m not in ('check', 'apply', 'remove') then
    raise exception 'mode must be check, apply or remove';
  end if;
  if m = 'apply' and current_setting('crevant.schedule_confirm') <> 'SCHEDULE THE NOTIFICATIONS WORKER' then
    raise exception 'apply needs the confirmation phrase: SCHEDULE THE NOTIFICATIONS WORKER';
  end if;
  if m = 'remove' and current_setting('crevant.schedule_confirm') <> 'UNSCHEDULE THE NOTIFICATIONS WORKER' then
    raise exception 'remove needs the confirmation phrase: UNSCHEDULE THE NOTIFICATIONS WORKER';
  end if;
  -- Scheduling needs the worker's claim (and its switch). Removing doesn't.
  if m in ('check', 'apply') and (to_regprocedure('public.svc_push_claim(text, integer)') is null
     or not exists (select 1 from ops.feature_switches where feature = 'push_notifications')) then
    raise exception 'refused: phone notifications (20270131990000) are not applied here';
  end if;
  if m in ('check', 'apply') and (exists (select 1 from pg_extension where extname = 'pg_net') or to_regnamespace('net') is not null) then
    raise exception 'refused: pg_net is installed here; the worker key must never pass through its request queue';
  end if;
  -- Member Production's function, staging's, or a local one in tests; nothing else.
  if u !~ '^(https://(brfdqkondnnzsguailcc|kpudeppgokpjhvaqrprn)\.supabase\.co|http://(kong|127\.0\.0\.1|localhost|host\.docker\.internal)(:\d+)?)/functions/v1/push-notifications/run$' then
    raise exception 'refused: the worker address must be the push-notifications function of member Production or staging (or a local one in tests)';
  end if;
  if m in ('check', 'apply') and (not exists (select 1 from pg_available_extensions where name = 'pg_cron') or not exists (select 1 from pg_available_extensions where name = 'http')) then
    raise exception 'refused: pg_cron and http are not available here';
  end if;
  if exists (select 1 from pg_extension e where e.extname = 'http' and e.extnamespace::regnamespace::text <> 'extensions') then
    raise exception 'refused: the http extension is installed outside the extensions schema here';
  end if;
  if to_regclass('cron.job') is not null then
    execute $q$select exists (select 1 from cron.job j where j.jobname = 'push-notifications'
                 and j.command !~ '/functions/v1/push-notifications/run')$q$ into other;
    if other then
      raise exception 'refused, nothing changed: a job named push-notifications exists that is not the notifications worker. Rename or remove it by hand first.';
    end if;
  end if;
  if m in ('check', 'apply') then
    if to_regclass('vault.decrypted_secrets') is null then
      raise exception 'refused: Supabase Vault is not available here';
    end if;
    if not exists (select 1 from vault.decrypted_secrets s where s.name = 'push_worker_key' and char_length(s.decrypted_secret) >= 32) then
      raise exception 'refused: store the worker key (at least 32 characters) in Vault as push_worker_key first, and set the same value as the push-notifications secret PUSH_WORKER_KEY';
    end if;
  end if;
end $$;

select current_setting('crevant.schedule_mode') <> 'remove' as installing \gset
\if :installing
create extension if not exists pg_cron;
create extension if not exists http with schema extensions;
\endif

do $$
declare
  m text := current_setting('crevant.schedule_mode');
  u text := current_setting('crevant.worker_url');
begin
  if to_regclass('cron.job') is null then
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'push-notifications') then
    perform cron.unschedule('push-notifications');
  end if;
  if m in ('check', 'apply') then
    -- Every minute. The switch is read first: while it is off the run ends
    -- here, without reading the key or making any request.
    perform cron.schedule('push-notifications', '* * * * *', pg_catalog.format($job$
do $worker$
declare
  k text;
  r extensions.http_response;
begin
  if not coalesce((select f.enabled from ops.feature_switches f where f.feature = 'push_notifications'), false) then
    return;
  end if;
  select s.decrypted_secret into k from vault.decrypted_secrets s where s.name = 'push_worker_key';
  if k is null or pg_catalog.char_length(k) < 32 then
    raise exception 'notifications worker failed: the worker key is missing from Vault';
  end if;
  perform pg_catalog.set_config('http.timeout_msec', '20000', true);
  begin
    r := extensions.http(('POST', %L,
           array[extensions.http_header('x-push-worker-key', k)],
           'application/json', '{}')::extensions.http_request);
  exception when others then
    if sqlerrm ~* 'time[ d]*out' then
      raise exception 'notifications worker failed: the worker timed out after 20 seconds';
    end if;
    raise exception 'notifications worker failed: network error reaching the worker';
  end;
  if r.status is distinct from 200 then
    raise exception 'notifications worker failed: the worker answered HTTP %%', r.status;
  end if;
end
$worker$
    $job$, u));
  end if;
end $$;

select to_regclass('cron.job') is not null as has_cron \gset
\if :has_cron
select jobname, schedule, active,
       case when command ~ 'extensions\.http\(' then 'http (synchronous)' else 'unknown' end as method,
       command ~ 'push_notifications' as guarded_by_switch
from cron.job where jobname = 'push-notifications';
\endif

select current_setting('crevant.schedule_mode') <> 'check' as change \gset
\if :change
  commit;
  \echo 'Done: the notifications schedule is now as shown above (no row means it was removed). It does nothing while push_notifications is off.'
\else
  rollback;
  \echo 'Check only: the schedule could be created (shown above), and all of it was rolled back. Nothing changed.'
\endif
