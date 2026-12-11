# Splitpost pilot launch record

The official record of the SP-ACT-001 controlled pilot launch on member Production and the SP-UX-002 v1.3 — Engagement & Experience Update release that preceded it. Times are Toronto unless marked UTC.

## 1. Official pilot dates

| Item | Value | Source |
|---|---|---|
| **Pilot start** | **December 11, 2026, 11:32** (fixed once reached) | Founder ran `owner-session/11b-pilot-start-now.sql`; `ops.pilot_baseline.starts_at` |
| **Pilot end (60 days)** | **February 9, 2027, 11:32** | Same query |
| Registration opened | December 11, 2026, right after the pilot start | Founder ran `owner-session/10-open-registration.sql`, unchanged |
| Registration state at opening | external access approved true; registration paused false; capacity 103 total, 50 a day, 25 per referrer a day | Result of step 10, reported by the founder |

The founder's accelerated launch decision of December 10 asked for December 10 to be recorded as the commencement *if* onboarding opened that night. It opened the next morning, so the actual timestamp above is the official start; every dependent date counts from it.

## 2. Dependent milestones (recalculated from the actual start)

| Milestone | Date | Condition (unchanged) |
|---|---|---|
| First full pilot day | December 12, 2026 | |
| First stability assessment | December 12 to 13, 2026 | One full stable pilot day on Production |
| Week-one pilot review | December 18, 2026 | Seven days of pilot evidence |
| **Group C earliest activation** (`ux13_home_suggestions`) | **December 18, 2026, 11:32** | A full baseline week of coverage measurement from the pilot start, its coverage and monitoring criteria, and explicit founder authorization. Not shortened or weakened |
| Group D (Feedback Recognition, Community Champions) | Not scheduled | Held: migrations 20270126400000 and 20270126500000 unreleased; policy publication, member re-acceptance and activation each need separate authorization; no economic change |
| Sample content schedule | Unchanged: later posts from December 12; simulation day 45 is January 25, 2027 | **Known gap KG-1:** the pilot runs to February 9, so its last 15 days (January 26 to February 9) have no scheduled sample posts. Recorded, not remedied: no additional sample content or expenditure is authorized (founder, December 11) |
| Feedback retention closeout | Within 30 days of the pilot evaluation formally closing | `docs/FEEDBACK.md` |

## 3. Gate 4 exceptions approved by the founder (December 10, 2026)

| # | Gate 4 condition | Exception | Safeguard that stays |
|---|---|---|---|
| GX-1 | All 132 opening posts published before registration opens | Removed. Registration may open while the remaining openers publish on their existing schedule | The schedule itself, publishing safeguards, sample creator disclosures |
| GX-2 | Connection Points issuance verified with a non-founder account before registration | Deferred to monitored pilot acceptance: the first genuine pilot members' awards are the evidence (`pilot-monitoring/01-pilot-monitor.sql`, `connection_points.pilot_members_earning`) | Every reward rule, switch and emergency pause unchanged; rewards simulated and non-redeemable |
| GX-3 | Pilot start December 12, 00:00 | Pilot start at the moment registration opened (December 11, 11:32), so the first members count as pilot members, not early access | 60 days; refusals in `11b` (no second start, never after registration opened) |

These sit beside the v1.3 exceptions E1 to E3 approved the same day (`docs/sp-ux-002/v1.3/13-PRODUCTION-AUTHORIZATION-REQUEST.md`).

## 4. The v1.3 release on member Production

| Step | Evidence | Result |
|---|---|---|
| CI on the release commit | PR #286 at c5aa828c, CI run 48682993240 | All six checks passed |
| Merge (squash) | `aae3a0a7b53a08c4dec360804e050ec5be1382fc`, December 10, 20:19 | Member app deployed by Vercel |
| Apply, first attempt | [run 48775962293](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/48775962293) | Refused at "The run is at the reviewed commit, and the mode and phrase agree", before connecting to anything. Nothing changed |
| **Apply** (backup confirmed by the founder) | [run 48776429275](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/48776429275) | Applied 20270126000000, 20270126100000, 20270126300000, 20270126600000; member checks passed (0 skipped, 4 held); 097 to 100 passed; 20270126400000 and 20270126500000 held |
| Diagnostic and smoke test | Founder | Reported complete; all seven smoke tests passed |
| Activation of Groups A and B | Founder | **Not yet confirmed by evidence:** the activation result row was not recorded. Confirmed by the monitor's `groups_a_b` (7 switches on, tx-0.3, 2 Home jobs); if fewer are on, activation is outstanding and needs founder action, not an assumption |
| Registration incident | Founder, December 11 | Invitees saw "Registration is paused": the pilot start and step 10 had not yet run. Read-only diagnostic confirmed it (paused, no pilot start, external access approved, all six step 10 prerequisites true); the founder ran `11b` then step 10. Configuration only; no code, CI or safeguard change |

## 5. Safeguards in force at launch

Capacity limits; adult-only eligibility; required policy acceptance (terms 1.1, privacy 1.3, standards 1.0, rewards 1.4, all interim); email verification and authentication safeguards; referral integrity (auto-confirm off); simulated, non-redeemable reward disclosures; sample creator disclosures; financial, security and privacy safeguards; emergency registration and earning pauses. Groups C and D inactive.

Emergency registration pause: `select ops.set_registration_settings('founder', 'EMERGENCY PAUSE: <reason>', true);`

## 6. Baseline week rules (founder, December 11)

The first seven days prioritise platform stability, genuine member adoption and validating the core value proposition over development velocity: no new features or unnecessary changes; no additional sample content or expenditure; critical defects escalated at once; non-critical improvements consolidated into `docs/BACKLOG.md`.

## 7. Operational monitoring

Daily, read only: `docs/sp-act-001/pilot-monitoring/01-pilot-monitor.sql` (registration success, activation, retention, publishing reliability, Connection Points, feedback, Home health, held groups). Alert levels and what to do: `docs/sp-act-001/pilot-monitoring/README.md`. Daily scorecard and the GX-2 closing criteria: `docs/sp-act-001/pilot-monitoring/SCORECARD.md`. No further Production change is authorized by this record.
