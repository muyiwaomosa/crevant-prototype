-- SP-ACT-001 owner session, step 11 (last): the formal 60-day pilot measurement start, 2026-12-12 00:00 America/Toronto,
-- the same day as simulation day 1. ops.set_pilot_start (20261228000000) accepts a future time, refuses a past one,
-- and fixes the start once it is reached; until then it can still be changed. Run it before that moment.
-- Running it again with the same time changes nothing. One statement (Dec 9, the G4-8 lesson): no transaction wrapper needed.
do $$
declare
  v_start constant timestamptz := '2026-12-12 00:00:00 America/Toronto';
  v_now timestamptz := (select b.starts_at from ops.pilot_baseline b);
begin
  if pg_catalog.now() >= v_start then
    raise exception 'STOP: 2026-12-12 00:00 Toronto has passed; the pilot start can no longer be set to it. Tell Claude';
  end if;
  if v_now is not null and v_now <> v_start then
    raise exception 'STOP: a different pilot start is already set (%); tell Claude before changing it', v_now;
  end if;
  if v_now is null then
    perform ops.set_pilot_start('founder', v_start, 'SP-ACT-001: formal 60-day pilot measurement start, simulation day 1');
  end if;
end $$;

-- Expected: pilot_starts_at 2026-12-12 05:00:00+00 (00:00 Toronto), one SP-ACT-001 event.
select b.starts_at as pilot_starts_at,
       (select count(*) from ops.pilot_baseline_events e where e.reason like 'SP-ACT-001%') as events
from ops.pilot_baseline b;
