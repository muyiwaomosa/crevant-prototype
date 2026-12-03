-- SP-MVP-EXT-001 round 3 stream L (20270113000000): schedules the loyalty
-- review hold expiry with pg_cron, hourly. Each run calls
-- sim.loyalty_expire_holds(null): a review hold past its due date that nobody
-- decided is released when no finding was confirmed and declined when one was
-- (ledger rows, actor 'engine', once). It makes no request and reads no key.
--
-- Members' own holds also resolve on their next award, so this step only
-- matters for members who stop reading while a hold is open: without it their
-- Points activity would keep showing the points as pending.
--
-- Staging or local only, run by hand with psql after the founder approves it.
-- Not run by any workflow. While clique_loyalty is off no award exists, so a
-- run changes nothing.
--
--   modes: check (one transaction, rolled back), apply (phrase
--   SCHEDULE THE LOYALTY HOLD EXPIRY), remove (phrase
--   UNSCHEDULE THE LOYALTY HOLD EXPIRY).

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
  if m = 'apply' and current_setting('crevant.schedule_confirm') <> 'SCHEDULE THE LOYALTY HOLD EXPIRY' then
    raise exception 'apply needs the confirmation phrase: SCHEDULE THE LOYALTY HOLD EXPIRY';
  end if;
  if m = 'remove' and current_setting('crevant.schedule_confirm') <> 'UNSCHEDULE THE LOYALTY HOLD EXPIRY' then
    raise exception 'remove needs the confirmation phrase: UNSCHEDULE THE LOYALTY HOLD EXPIRY';
  end if;
  if to_regnamespace('cron') is null then
    raise exception 'refused: pg_cron is not installed here';
  end if;
  if m in ('check', 'apply') and to_regprocedure('sim.loyalty_expire_holds(uuid)') is null then
    raise exception 'refused: 20270113000000 (sim.loyalty_expire_holds) is not applied here';
  end if;
end $$;

select case when current_setting('crevant.schedule_mode') in ('check', 'apply')
            then cron.schedule('loyalty-hold-expiry', '17 * * * *', 'select sim.loyalty_expire_holds(null)')
       end as scheduled;
select case when current_setting('crevant.schedule_mode') = 'remove'
            then cron.unschedule(j.jobid) end as unscheduled
from cron.job j where j.jobname = 'loyalty-hold-expiry';

select current_setting('crevant.schedule_mode') in ('apply', 'remove') as commit_it \gset
\if :commit_it
  commit;
  \echo 'Done: the loyalty hold expiry schedule was changed as asked.'
\else
  rollback;
  \echo 'Check only: scheduling succeeded inside the transaction and was rolled back. Nothing changed.'
\endif
