-- SP-ACT-001 owner session, step 9. FINAL STEP. THIS OPENS MEMBER REGISTRATION ON PRODUCTION.
-- Opens the launch gate (if closed), unpauses registration (if paused) and sets the formal pilot start
-- to now (if not set). Capacity stays as D2 set it. Refuses, changing nothing, unless every earlier step is done.
-- Emergency stop afterwards: select ops.set_registration_settings('founder', 'EMERGENCY PAUSE: <reason>', true);
begin;
do $$
begin
  if ops.required_policies() is distinct from '{"terms":"1.1-interim","privacy":"1.3-interim","standards":"1.0-interim","rewards":"1.4-interim"}'::jsonb then
    raise exception 'STOP: the published policy versions are not required (step 2)';
  end if;
  if not ops.feature_on('registration_funnel') then
    raise exception 'STOP: registration_funnel is off (step 3)';
  end if;
  if not exists (select 1 from social.official_account) then
    raise exception 'STOP: the official account is not set up (step 4)';
  end if;
  if (select count(*) from ops.managed_accounts m where m.kind = 'sample_creator' and m.retired_at is null) <> 22
     or (select p.paused from ops.sample_publishing p) then
    raise exception 'STOP: 22 sample creators with publishing resumed are expected (steps 5 to 7)';
  end if;
  if (select (s.total_cap, s.daily_cap, s.per_referrer_daily_cap) <> (103, 50, 25) from ops.registration_settings s) then
    raise exception 'STOP: the registration capacity is not D2 (103, 50, 25); see step 8';
  end if;
  if (select b.starts_at is not null and b.starts_at <= pg_catalog.now() from ops.pilot_baseline b) then
    raise notice 'The pilot start is already set and reached; it is left as it is';
  end if;
end $$;
select ops.set_external_access('founder', true, 'APPROVE EXTERNAL MEMBER ACCESS');
select ops.set_registration_settings('founder', 'SP-ACT-001 formal pilot start: registration open (D2 capacity)', false)
where (select s.paused from ops.registration_settings s);
select ops.set_pilot_start('founder', pg_catalog.now(), 'SP-ACT-001 formal pilot start: registration opened')
where (select b.starts_at from ops.pilot_baseline b) is null;
commit;

-- Expected: external_access_approved true, registration_paused false, pilot_starts_at set, capacity 103, 50, 25.
select m.external_access_approved,
       s.paused as registration_paused,
       (select b.starts_at from ops.pilot_baseline b) as pilot_starts_at,
       s.total_cap, s.daily_cap, s.per_referrer_daily_cap
from ops.member_launch_settings m cross join ops.registration_settings s;
