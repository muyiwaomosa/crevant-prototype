-- SP-ACT-001 Gate 4, founder exception of December 10, 2026: the formal 60-day pilot starts NOW, just before
-- registration opens (run 10-open-registration.sql right after). One statement. Refuses, changing nothing, if a pilot
-- start has already been reached, or if registration is already open (members who joined before the start would count
-- as early access).
do $$
declare
  v_set timestamptz := (select b.starts_at from ops.pilot_baseline b);
begin
  if v_set is not null and v_set <= pg_catalog.now() then
    raise exception 'STOP: the pilot already started at %; nothing changed. Tell Claude', v_set;
  end if;
  if not (select s.paused from ops.registration_settings s) then
    raise exception 'STOP: registration is already open; nothing changed. Tell Claude';
  end if;
  perform ops.set_pilot_start('founder', pg_catalog.now(),
    'SP-ACT-001: formal 60-day pilot start brought forward to December 10, 2026 (founder decision), just before registration opens');
end $$;
-- Expected: pilot_starts_at today (Dec 10, Toronto), pilot_ends_toronto 60 days later, one more SP-ACT-001 event.
select pg_catalog.to_char(b.starts_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') as pilot_starts_toronto,
       pg_catalog.to_char((b.starts_at + interval '60 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') as pilot_ends_toronto,
       (select count(*) from ops.pilot_baseline_events e where e.reason like 'SP-ACT-001%') as events
from ops.pilot_baseline b;
