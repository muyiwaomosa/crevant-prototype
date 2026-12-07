-- STAGING ONLY. Opens or closes genuine registration on staging so the founder can run the real email journeys
-- of SP-ACT-001 (rows 4, 6, 7 and 11: real sign-up, real confirmation emails, real links). Run by the workflow
-- "Staging registration window" (.github/workflows/staging-registration-window.yml):
--   STAGING_FOUNDER_ACCOUNT_ID=... psql "$STAGING_DB_URL" -X -q -v mode=status -f scripts/db/staging-registration-window.sql
--   mode=open    registration unpaused and the external access gate opened (one transaction); caps unchanged
--   mode=close   registration paused and the gate closed again (one transaction)
--   mode=status  read only: paused, gate, caps, registrations today
-- Every change goes through the recording functions (ops.set_registration_settings and ops.set_external_access),
-- so ops.registration_setting_events and ops.member_launch_events show who did it ('staging-registration-window').
--
-- Refuses, changing nothing: member Production (env_identity.marker), a database whose launch founder is not
-- STAGING_FOUNDER_ACCOUNT_ID (the staging founder, a staging environment secret), and a connection that is not the
-- database owner.
\set ON_ERROR_STOP on
\set VERBOSITY terse
\set SHOW_CONTEXT never
\pset footer off

\if :{?mode}
\else
  \set mode ''
\endif
\getenv rw_founder STAGING_FOUNDER_ACCOUNT_ID
\if :{?rw_founder}
\else
  \set rw_founder ''
\endif

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';
select set_config('rw.mode', :'mode', true) is not null as mode_set,
       set_config('rw.founder', lower(btrim(:'rw_founder')), true) is not null as founder_set \gset

do $$
declare
  v_mode text := current_setting('rw.mode');
  v_founder text := current_setting('rw.founder');
begin
  if v_mode not in ('open', 'close', 'status') then
    raise exception 'refused: set -v mode=open, close or status';
  end if;
  if pg_catalog.to_regclass('env_identity.marker') is not null then
    raise exception 'refused: this is the member Production database (env_identity.marker); the registration window is for staging only';
  end if;
  if v_founder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not exists (select 1 from ops.member_launch_settings s where s.id and s.founder_user_id = v_founder::uuid) then
    raise exception 'refused: this database''s launch founder is not the staging founder account (STAGING_FOUNDER_ACCOUNT_ID); the registration window is for staging only';
  end if;
  if v_mode <> 'status' and not pg_catalog.has_function_privilege('ops.set_external_access(text, boolean, text)', 'execute') then
    raise exception 'refused: the connection is not the database owner';
  end if;
  if v_mode = 'open' then
    perform ops.set_registration_settings('staging-registration-window', 'SP-ACT-001 founder email acceptance on staging', p_paused => false);
    perform ops.set_external_access('staging-registration-window', true, 'APPROVE EXTERNAL MEMBER ACCESS');
  elsif v_mode = 'close' then
    perform ops.set_registration_settings('staging-registration-window', 'SP-ACT-001 founder email acceptance on staging finished', p_paused => true);
    perform ops.set_external_access('staging-registration-window', false, null);
  end if;
end $$;

select 'STAGING REGISTRATION WINDOW: ' || current_setting('rw.mode') || '; registration '
       || case when r.paused then 'paused' else 'unpaused' end
       || '; external access ' || case when coalesce(m.external_access_approved, false) then 'open' else 'closed' end
       || '; caps total ' || r.total_cap || ', daily ' || r.daily_cap || ', per referrer daily ' || r.per_referrer_daily_cap
       || '; registrations ' || (select count(*) from ops.registrations)
       || ' (today ' || (select count(*) from ops.registrations x
                         where (x.claimed_at at time zone 'America/Toronto')::date = (pg_catalog.now() at time zone 'America/Toronto')::date) || ')'
       as result
from ops.registration_settings r cross join ops.member_launch_settings m
where r.id and m.id;

commit;
