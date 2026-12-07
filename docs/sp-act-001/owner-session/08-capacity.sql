-- SP-ACT-001 owner session, step 8: registration count verification (F8, docs/sp-act-001/ACCEPTANCE-PACKAGE.md section 8). Read only.
-- Expected: total_cap 103, daily_cap 50, per_referrer_daily_cap 25 (D2); max_per_referrer_in_a_day 25 or less.
select (select count(*) from ops.registrations)                                    as registered,
       s.total_cap,
       s.total_cap - (select count(*) from ops.registrations)                      as places_left,
       (select count(*) from ops.registrations r
         where (r.claimed_at at time zone 'America/Toronto')::date
             = (pg_catalog.now() at time zone 'America/Toronto')::date)             as registered_today,
       s.daily_cap,
       (select coalesce(max(n), 0) from (
          select count(*) n from ops.registrations r where r.referrer_id is not null
          group by r.referrer_id, (r.claimed_at at time zone 'America/Toronto')::date) x) as max_per_referrer_in_a_day,
       s.per_referrer_daily_cap, s.paused, s.updated_by, s.updated_at,
       (select count(*) from ops.registrations where kind = 'invitation')          as by_invitation,
       (select count(*) from ops.registrations where kind = 'referral')            as by_referral,
       (select count(*) from ops.member_access)                                    as member_access_rows
from ops.registration_settings s;
