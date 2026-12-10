-- SP-ACT-001 owner session, step 10. THIS OPENS CONTROLLED MEMBER REGISTRATION ON PRODUCTION.
-- Opens the launch gate (if closed) and unpauses registration (if paused). Capacity stays as D2 set it.
-- It does not set the pilot start (step 11). Refuses, changing nothing, unless every earlier step is done.
-- Emergency stop afterwards: select ops.set_registration_settings('founder', 'EMERGENCY PAUSE: <reason>', true);
-- One statement (changed Dec 9, the G4-8 lesson): the checks and both changes are in one do block, so they commit together
-- or not at all, however the SQL Editor groups statements. A STOP can never be followed by an opening.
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
  perform ops.set_external_access('founder', true, 'APPROVE EXTERNAL MEMBER ACCESS');
  if (select s.paused from ops.registration_settings s) then
    perform ops.set_registration_settings('founder', 'SP-ACT-001: controlled registration open (D2 capacity), after the smoke test', false);
  end if;
end $$;

-- Expected: external_access_approved true, registration_paused false, capacity 103, 50, 25.
select m.external_access_approved,
       s.paused as registration_paused,
       s.total_cap, s.daily_cap, s.per_referrer_daily_cap
from ops.member_launch_settings m cross join ops.registration_settings s;
