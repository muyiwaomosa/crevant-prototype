# Reconciliation: workstream identifier and registration capacity

Kept separate from the assessment, as directed. Both items need a founder decision; nothing here changes a setting or a file outside this folder.

## 1. Duplicate workstream identifier (SP-UX-004)

**What clashes.** Member Activation & Content Seeding was introduced as SP-UX-004, but SP-UX-004 already names accepted work in the repository:

* `docs/design/ux-004/` and `FOUNDER-ACCEPTANCE-2026-11-28.md` (accepted 18 of 18 on November 29);
* `supabase/members-held-migrations.txt:22`: "20261227000000 ... held until the founder approves SP-UX-004 for member Production";
* the headers of that migration and its tests.

Reusing the number would make the held migration's release condition ambiguous: an approval of this assessment could be read as releasing it.

**Free identifiers.** SP-UX-005 to SP-UX-015 are unused. SP-UX-016 appears once, in `AccountPage.tsx`.

**Recommendation.** Give this workstream a new identifier and leave SP-UX-004 meaning exactly what the repository already records. Two options:

| Option | Identifier | Notes |
|---|---|---|
| A (recommended) | **SP-ACT-001 Member Activation & Content Seeding** | Separates activation and seeding (operations, content, policies, analytics) from UX refinement releases |
| B | SP-UX-005 | Stays in the UX series; fine if the founder prefers one series |

Until decided, the assessment lives in the neutral folder `docs/member-activation/` and uses no number. Once decided: rename references in this folder, add the entry to the implementation register, and add a one-line note to SP-UX-004's acceptance record that the activation workstream is separate.

## 2. Registration capacity versus the recorded governance

**What is recorded.**

* `docs/LEGAL-GOVERNANCE.md:15` (section 2): at most 25 registrations at a time, with `total_cap` set to existing registrations plus 25; at most 10 a day; at most 2 a day per member's link.
* Section 3 (line 34): raising the cap above 25 needs a **Reassessment** recorded in section 7, not professional legal review.
* Section 7, December 5 (lines 97 and 98): the A2 reassessment for the 60-day pilot kept 25 places, 10 a day and 2 a day per link; activation A3 to A5 started with 25 places.
* `docs/EARLY-ACCESS-ACTIVATION.md:433-439`: `ops.registration_check` refuses when `count(*) from ops.registrations >= total_cap`, so `total_cap` counts every past registration, and the runbook sets it to registrations plus 25.

**What Production showed** (from the founder's verification output in this conversation): `total_cap` 103, `daily_cap` 50, `per_referrer_daily_cap` 25.

**Assessment.**

| Setting | Recorded | Production | Within the record? |
|---|---|---|---|
| Total | registrations + 25 | 103 | Only if there are at least 78 registrations already; needs the current count to say |
| Daily | 10 | 50 | No |
| Per referrer per day | 2 | 25 | No |

The daily and per-referrer limits are above what was decided on December 5. No harm follows while invitations are paused or few, but the recorded governance and the live settings disagree, and the per-referrer limit in particular is the control that stops one link being shared widely.

**Founder choice.**

1. **Restore the recorded limits** (recommended for now): set `total_cap` to the current registration count plus 25, `daily_cap` 10 and `per_referrer_daily_cap` 2 with `ops.registration_settings`, recording the reason. No reassessment needed.
2. **Keep or raise the limits deliberately**: record a Reassessment in LEGAL-GOVERNANCE section 7 that states the new numbers and the reasons, as section 3 requires.

Either way, sample creator accounts are provisioned outside registration (assessment section 8) and never use any of these places.

**Check to run first** (read only, owner session):

```sql
select (select count(*) from ops.registrations) as registered,
       s.total_cap, s.daily_cap, s.per_referrer_daily_cap, s.paused, s.updated_by, s.updated_at
from ops.registration_settings s;
```

`registered + 25 = total_cap` means the total is as recorded.
