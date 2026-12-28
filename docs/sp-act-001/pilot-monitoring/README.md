# Pilot operational monitoring

The daily scorecard and how GX-2 (the deferred Connection Points verification) is closed: [SCORECARD.md](SCORECARD.md).

`01-pilot-monitor.sql` is read only: one select from the pilot start (December 11, 2026, 11:32 Toronto). Run it in the member Production SQL Editor once a day, ideally late afternoon Toronto, and whenever something looks wrong; send the result to Claude. It changes nothing.

| Area | Healthy | Act on |
|---|---|---|
| registration | `registration_paused` false, `external_access_approved` true, capacity [103, 50, 25] | Paused unexpectedly; `refusals_since_start` growing for `invalid`, `paused` or `closed`; `registered_since_start` near 103 (capacity) |
| activation | Most registrants have `with_member_access` and `opened_home`; reads and Clique joins follow | Registrants without member access (joining not finished); nobody qualifying a read after a day |
| retention | `returned_after_signup_day` rising with `eligible_for_return` | Few returns after day two |
| publishing | `queue_paused` false, cron active, `failed_since_start` 0, `overdue_15_min` 0 | Any failure or overdue post |
| connection_points | `earning_paused` false; `gx2_genuine_member_awards` above 0 once members read new Clique posts (GX-2 evidence); `points_to_sample_accounts` 0 | Sample accounts earning (stop and report); refusals other than the expected eligibility reasons |
| groups_a_b | `switches_on` 7, `active_taxonomy` tx-0.3, `home_jobs` 2 | Fewer than 7 on: Groups A and B are not (fully) activated; report, do not activate without authorization |
| feedback | New items reviewed daily | Bugs blocking joining or reading |
| home_health | No alerts; latest daily check `measure_healthy` true, `failsafe_acted` false | Any alert, or the fail-safe acting |
| held_groups | All three false | Any true: Groups C and D must stay off |

Emergency registration pause: `select ops.set_registration_settings('founder', 'EMERGENCY PAUSE: <reason>', true);`
