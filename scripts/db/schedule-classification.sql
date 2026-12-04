-- SP-MVP-EXT-001 stream B (WP3), FOUNDATIONS: schedules the classify-posts
-- worker with pg_cron and the synchronous http extension, the same way the
-- photo cleanup is scheduled (scripts/db/staging-schedule-media-drain.sql):
-- the key is read from Supabase Vault at each run (never stored in this file,
-- the repository, GitHub or Vercel, and never printed), the request is made
-- inside the cron run (nothing queued in a table; pg_net is refused), 20
-- second limit, anything but HTTP 200 recorded as a failed run with a short
-- message.
--
-- GUARDED BY THE SWITCH: every run first reads ops.feature_switches and
-- returns at once, with no request at all, while content_classification is
-- off (it is created off). So scheduling it changes nothing until the founder
-- turns the switch on; turning the switch off stops calls within a minute.
--
-- Staging or local only. Member Production is refused by address (the
-- function is not deployed or approved there). Not run by any workflow yet:
-- run by hand with psql, after the founder approves deploying classify-posts
-- to staging, and only after:
--   1. the Edge Function secret CLASSIFY_WORKER_KEY (at least 32 random
--      characters) is set for classify-posts;
--   2. the same value is stored in Vault under the name classify_worker_key.
--
--   modes: check (one transaction, rolled back), apply (phrase
--   SCHEDULE THE CLASSIFICATION WORKER), remove (phrase
--   UNSCHEDULE THE CLASSIFICATION WORKER).
-- Optional: -v worker_url=<url> (local tests only; defaults to staging's function).

\set ON_ERROR_STOP on
\pset footer off
\if :{?worker_url}
\else
  \set worker_url 'https://kpudeppgokpjhvaqrprn.supabase.co/functions/v1/classify-posts/run'
\endif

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
  if m = 'apply' and current_setting('crevant.schedule_confirm') <> 'SCHEDULE THE CLASSIFICATION WORKER' then
    raise exception 'apply needs the confirmation phrase: SCHEDULE THE CLASSIFICATION WORKER';
  end if;
  if m = 'remove' and current_setting('crevant.schedule_confirm') <> 'UNSCHEDULE THE CLASSIFICATION WORKER' then
    raise exception 'remove needs the confirmation phrase: UNSCHEDULE THE CLASSIFICATION WORKER';
  end if;
  -- Scheduling needs the classification queue (and its switch). Removing doesn't.
  if m in ('check', 'apply') and (to_regclass('intel.classification_jobs') is null
     or not exists (select 1 from ops.feature_switches where feature = 'content_classification')) then
    raise exception 'refused: the classification queue (20270105000000) is not applied here';
  end if;
  if m in ('check', 'apply') and (exists (select 1 from pg_extension where extname = 'pg_net') or to_regnamespace('net') is not null) then
    raise exception 'refused: pg_net is installed here; the worker key must never pass through its request queue';
  end if;
  -- Staging's function, or a local one in tests. Never member Production.
  if u !~ '^(https://kpudeppgokpjhvaqrprn\.supabase\.co|http://(kong|127\.0\.0\.1|localhost|host\.docker\.internal)(:\d+)?)/functions/v1/classify-posts/run$' then
    raise exception 'refused: the worker address must be staging''s classify-posts function (or a local one in tests)';
  end if;
  if m in ('check', 'apply') and (not exists (select 1 from pg_available_extensions where name = 'pg_cron') or not exists (select 1 from pg_available_extensions where name = 'http')) then
    raise exception 'refused: pg_cron and http are not available here';
  end if;
  if exists (select 1 from pg_extension e where e.extname = 'http' and e.extnamespace::regnamespace::text <> 'extensions') then
    raise exception 'refused: the http extension is installed outside the extensions schema here';
  end if;
  if to_regclass('cron.job') is not null then
    execute $q$select exists (select 1 from cron.job j where j.jobname = 'classify-posts'
                 and j.command !~ '/functions/v1/classify-posts/run')$q$ into other;
    if other then
      raise exception 'refused, nothing changed: a job named classify-posts exists that is not the classification worker. Rename or remove it by hand first.';
    end if;
  end if;
  if m in ('check', 'apply') then
    if to_regclass('vault.decrypted_secrets') is null then
      raise exception 'refused: Supabase Vault is not available here';
    end if;
    if not exists (select 1 from vault.decrypted_secrets s where s.name = 'classify_worker_key' and char_length(s.decrypted_secret) >= 32) then
      raise exception 'refused: store the worker key (at least 32 characters) in Vault as classify_worker_key first, and set the same value as the classify-posts secret CLASSIFY_WORKER_KEY';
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
  if exists (select 1 from cron.job where jobname = 'classify-posts') then
    perform cron.unschedule('classify-posts');
  end if;
  if m in ('check', 'apply') then
    -- Every minute. The switch is read first: while it is off the run ends
    -- here, without reading the key or making any request.
    perform cron.schedule('classify-posts', '* * * * *', pg_catalog.format($job$
do $worker$
declare
  k text;
  r extensions.http_response;
begin
  if not coalesce((select f.enabled from ops.feature_switches f where f.feature = 'content_classification'), false) then
    return;
  end if;
  select s.decrypted_secret into k from vault.decrypted_secrets s where s.name = 'classify_worker_key';
  if k is null or pg_catalog.char_length(k) < 32 then
    raise exception 'classification worker failed: the worker key is missing from Vault';
  end if;
  perform pg_catalog.set_config('http.timeout_msec', '20000', true);
  begin
    r := extensions.http(('POST', %L,
           array[extensions.http_header('x-classify-worker-key', k)],
           'application/json', '{}')::extensions.http_request);
  exception when others then
    if sqlerrm ~* 'time[ d]*out' then
      raise exception 'classification worker failed: the worker timed out after 20 seconds';
    end if;
    raise exception 'classification worker failed: network error reaching the worker';
  end;
  if r.status is distinct from 200 then
    raise exception 'classification worker failed: the worker answered HTTP %%', r.status;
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
       command ~ 'content_classification' as guarded_by_switch
from cron.job where jobname = 'classify-posts';
\endif

select current_setting('crevant.schedule_mode') <> 'check' as change \gset
\if :change
  commit;
  \echo 'Done: the classification schedule is now as shown above (no row means it was removed). It does nothing while content_classification is off.'
\else
  rollback;
  \echo 'Check only: the schedule could be created (shown above), and all of it was rolled back. Nothing changed.'
\endif
