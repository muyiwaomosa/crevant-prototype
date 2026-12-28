# SP-ACT-001 owner session: activation on member Production

One sitting, in this order, on **December 8, 2026** (America/Toronto). Member Production is Supabase project `brfdqkondnnzsguailcc`, behind `app.splitpost.ca`.

* **SQL Editor:** https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/sql/new (owner session). Open the file named in the step, copy all of it, paste, Run. The editor shows the result of the last statement.
* **Files:** `docs/sp-act-001/owner-session/`. Each SQL step refuses with a message starting `STOP:` and changes nothing when something before it is missing.
* **Simulation start date: 2026-12-12** (day 1). The 132 opening posts publish on December 9, 10 and 11; day 45 is January 25, 2027. The first post is due on December 9 at 06:50 Toronto, so step 7 must finish before then.
* Time: about 60 minutes. Steps 10 and 11 can wait for a later day (step 11 must run before December 12, 00:00 Toronto).

## Before the session

| Who | What | Done when |
|---|---|---|
| Done | The eight SP-ACT-001 migrations applied and checked on member Production (apply run 47867291578, check run 47873289386, December 7) | Done |
| Done | The referral automation migration 20270124300000 applied (apply run 47922490206, December 7). `referral_auto_confirm` is **off** and must stay off until the updated Rewards Rules are published and required (`REFERRAL-ACTIVATION.md`) | Done |
| Done | PR #265 (onboarding and profile release) merged December 7, 22:35 UTC. Confirm the `splitpost-app` deployment of `main` is Ready before step 10 | Deployment Ready |
| Founder | Choose the mailbox and domain for the aliases, for example `ops` and `splitpost.ca`: one mailbox Splitpost controls (F3). Alias delivery was verified on staging (ACCEPTANCE-PACKAGE section 6); if not, do that first | You know `<mailbox>` and `<domain>` |
| Done | Policy texts published by PR #259 (Terms 1.1-interim, Privacy Notice 1.3-interim, Rewards Rules 1.4-interim, effective December 8, 2026). They are **not yet required**: step 2c requires them | Done |
| Claude | If the session moves past December 8: regenerate the content for a later start date (command at the end) and change the effective date in the PR | New files committed |

## 1. Read-only pre-checks

* **Where:** SQL Editor.
* **Paste:** `01-prechecks.sql`. It only reads.
* **Expected:**
  * `migrations`: `sp_act_001_all_eight` true, `held_recorded` empty; `latest` 20270124300000 and `referral_auto_confirm_released` true (applied December 7);
  * `rewards`: `handover_recorded` true, `consolidated_rules_in_force` true, `referral_award_cp_after_handover` 10, `loyalty_config_in_force` loyalty-eb2-a, `reading_rule_in_force` reading-v3. Note `rule_version` and `unified_economy` as shown;
  * `registration`: `total_cap` 103, `daily_cap` 50, `per_referrer_daily_cap` 25, `max_per_referrer_in_a_day` 25 or less. Note `registered`, `places_left` and `paused`;
  * `launch_gate`: `launch_founder_set` true, `gate_trigger_enabled` true. Note `external_access_approved` and `pilot_starts_at`;
  * `policies_required`: terms 1.0-interim, privacy 1.2-interim, standards 1.0-interim, rewards 1.3-interim;
  * `switches.registration_funnel` false, `switches.ads` false, `switches.referral_auto_confirm` false (it exists since 20270124300000; it stays off until the updated Rewards Rules are published and required), `taxonomy_active` tx-0.2;
  * `official_account_set_up` false, `sample.creators` 0, `sample.queued` 0, `sample.queue_paused` true, `pg_cron_installed` true.
* **Note:** if `registration.paused` is false and `external_access_approved` is true, registration is already open today. To keep sign-ups closed until step 10, pause now: `select ops.set_registration_settings('founder', 'SP-ACT-001: paused until the owner session ends', true);`.
* **Stop if:** a migration is missing, a held version is recorded, capacity is not 103, 50, 25, the gate trigger is off, or an official account, sample creator or queued post already exists. Send the output to Claude.

The rule version check on its own, read only:

```sql
select r.rule_version, r.paused, r.unified_economy,
       h.retired_at is not null as handover_recorded, h.retired_at as handover_at,
       sim.legacy_content_retired() as consolidated_rules_in_force,
       (select l.config_version from sim.loyalty_settings l) as loyalty_config_in_force
from sim.reward_settings r cross join sim.legacy_handover h;
```

## 2. Policy publication (F1)

**2a. Approve and merge. Done:** the founder merged the publication PR (#259) on December 7, 2026 (14:17 UTC), which approved the texts and deployed `main` to `app.splitpost.ca`. Nothing to do here; go to 2b.

**2b. Verify live,** once the Vercel deployment of `splitpost-app` is Ready:
* https://app.splitpost.ca/terms shows Version 1.1-interim, effective December 8, 2026;
* https://app.splitpost.ca/member-privacy shows 1.3-interim, December 8, 2026;
* https://app.splitpost.ca/rewards-rules shows 1.4-interim, December 8, 2026;
* https://app.splitpost.ca/community-standards still shows 1.0-interim.

**2c. Require them,** within minutes of 2b.
* **Where:** SQL Editor.
* **Paste:** `02-policy-requirements.sql`.
* **Expected:** `versions_match` true.
* **Stop if:** it can't run within minutes: roll back the Vercel deployment to the previous build in the same sitting (PUBLICATION-PLAN.md).

**2d. Accept as a member.**
* **Where:** https://app.splitpost.ca/app, signed in as yourself.
* **Do:** **Updated Splitpost policies** lists the Terms, Privacy Notice and Rewards Rules. Accept.
* **Expected:** the app opens as usual. Control Center refuses until you have accepted.

## 3. Registration funnel on (F6)

* **Where:** https://app.splitpost.ca/app/control, Operational switches.
* **Do:** reason `SP-ACT-001 F6: Privacy Notice 1.3-interim published and required`, then turn **Registration funnel** on.
* **Check:** SQL Editor, paste `03-funnel-check.sql`. **Expected:** `enabled` true, `last_event` with your reason, `versions_match` true.
* **Stop if:** `versions_match` is false. Turn the switch off and go back to step 2.

## 4. The 23 Splitpost-managed accounts and the official account (F9, R2.1)

**4a. Create the 23 accounts in one block** (the official account and the 22 sample creators, in place of the dashboard).
* **Where:** SQL Editor.
* **Paste:** `04a-create-accounts.sql`, after replacing `<mailbox>` and `<domain>` on the two lines marked EDIT. Use the same two values in 4b and 5.
* **What it does:** creates `<mailbox>+official@<domain>` and `<mailbox>+sample-<topic>@<domain>` for the 22 topics, confirmed, with no password and sign-in disabled. The profile row comes from the usual trigger; nothing else (no membership, registration or policy acceptance).
* **Expected:** 23 rows, each `confirmed` true, `password_stored` false, `sign_in_disabled` true, `has_profile` true, `has_email_identity` true, `member` false.
* **Stop if:** `STOP:`. It created nothing. "already exist" lists addresses made some other way (for example in the dashboard) or already provisioned: send the message to Claude. Running it again after a success is safe; it keeps the 23 it made.

**4b. Set up the official account.**
* **Paste:** `04b-official-account.sql` (same two EDIT lines).
* **Expected:** one row: `username` splitpost, `sign_in_disabled` true, `welcome_post` true, `actions` "published, account_set_up".
* **Stop if:** `STOP:` or "setup refused". Tell Claude.

## 5. Provision the 22 sample creators

* **Where:** SQL Editor.
* **Paste:** `05-provision-sample-creators.sql` (same two EDIT lines). Names, usernames, bios and topics come from `content/PERSONAS.md`.
* **Expected:** 22 rows, each `active` true, `publishing_paused` false, `sign_in_disabled` true.
* **Stop if:** `STOP: ... not found` or `not confirmed`: step 4a did not complete. Run 4a again, then this file. Nothing was provisioned.

## 6. Content: 2,112 posts

* **Where:** SQL Editor.
* **Paste, in order, one at a time:** `06-content-1.sql` to `06-content-5.sql` (280, 450, 237, 438 and 92 KB).
* **Expected `queued_total`:** 440, 1056, 1364, 1980, 2112. `first_at` is 2026-12-09 11:50 UTC (06:50 Toronto); the last file shows `last_at` on January 25, 2027 (Toronto).
* **Stop if:** `STOP: ... already due` (the session ran late: nothing loaded; Claude regenerates the files for a later start date), or any error other than `duplicate key` (which means that file is already loaded and nothing changed). Send it to Claude.

## 7. Publishing schedule

**7a. Install the jobs.**
* **Where:** SQL Editor.
* **Paste:** `07a-cron-jobs.sql`.
* **Expected:** `sample-publishing` (`* * * * *`) and `registration-funnel-retention` (`41 4 * * *`) listed, `active` true, the earlier jobs unchanged.
* **Stop if:** `STOP: pg_cron is not enabled`: enable it at https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/database/extensions, then run again.

**7b. Resume the queue.** Now, before 06:50 Toronto on December 9.
* **Paste:** `07b-resume-queue.sql`.
* **Expected:** 22 rows, `queue_paused` false, `approved_remaining` 96, `failed_total` 0, `buffer_low` false.
* **Stop if:** `STOP: ... already due`: the session ran past the first post time. Leave the queue paused and tell Claude: resuming would publish the overdue posts all at once.

**Monitoring from December 9** (read only): `select * from ops.sample_queue_status order by topic;` and `select * from ops.sample_daily_shortfall(current_date);`. Emergency stop: `select ops.sample_queue_pause('founder', 'incident: <why>');`.

## 8. Registration capacity (F8, D2)

* **Where:** SQL Editor.
* **Paste:** `08-capacity.sql`. It only reads.
* **Expected:** `total_cap` 103, `daily_cap` 50, `per_referrer_daily_cap` 25, `max_per_referrer_in_a_day` 25 or less.
* **Do:** send the row to Claude, who records it in `docs/LEGAL-GOVERNANCE.md` section 7.
* **Stop if:** any cap differs from D2. To restore D2: `select ops.set_registration_settings('founder', 'D2: total 103, 50 a day, 25 a day per referrer', null, 103, 50, 25);`, then run `08-capacity.sql` again.

## 9. Smoke test

**9a. Read only.**
* **Where:** SQL Editor.
* **Paste:** `09-smoke-test.sql`.
* **Expected:** every value true, and `cron_jobs` lists registration-funnel-retention and sample-publishing.

**9b. In the app,** signed in as yourself:
* https://app.splitpost.ca/app/u/splitpost shows the official Splitpost account and its welcome post.
* https://app.splitpost.ca/app/u/rosacooks shows Rosa Delgado with the badge "Sample creator, run by Splitpost" and the disclosure in her bio.
* https://app.splitpost.ca/app/about/sample-creators explains the sample creators.
* https://app.splitpost.ca/terms, https://app.splitpost.ca/member-privacy and https://app.splitpost.ca/rewards-rules show 1.1-interim, 1.3-interim and 1.4-interim.

**9c. Supabase Auth settings** (member Production project, dashboard). On staging, registration failed until sign-ups were allowed (founder acceptance, December 7):
* Authentication, Sign In / Providers: **Allow new users to sign up** is on, the Email provider is enabled and **Confirm email** is on.
* Authentication, URL Configuration: Site URL `https://app.splitpost.ca`, and the redirect URLs include `https://app.splitpost.ca/auth/confirm` (no staging or localhost entries).
* Authentication, Emails, SMTP Settings: custom SMTP (Resend) enabled.

* **Stop if:** any value is false or a page is wrong. Do not open registration; send it to Claude.

## 9b. Opening posts before registration (founder-approved change, December 8)

Run after step 9 and before step 10. `07c-opening-posts-now.sql` pauses the queue, brings the 132 opening posts (batch `seed-1`, six per creator) forward through the existing queue and worker, keeps the loader's spacing rules (4 hours per creator, 3 minutes between creators) and the other 1,980 posts' dates, and resumes the queue. Expected: `moved` 132, `first_due` about 5 minutes later, `last_due` about 21 hours later, `queue_paused` false, `rest_unchanged` true. After `last_due` passes, run `07d-opening-posts-check.sql` (read only): every value true, `opening_published` 132. Then step 10.

**Paused on December 8 for visual content (22 introductions published, 110 waiting).** Before resuming, in this order: 20270125000000 (sample media) applied; formats set from `docs/sp-act-001/media/format-plan.json` by running `docs/sp-act-001/media/03-set-formats.sql` (`ops.sample_set_formats`; 90 photo and 2,022 text: travel-s05 and family-s06 text-only by founder decision, and the posts after the opening text as approved, Gate 4 option A); each reviewed image batch staged by the `Sample creator media upload` workflow and applied with the batch's `apply.sql`; then `07e-reschedule-opening-posts.sql` with its first time set (Toronto). It keeps the queue paused, plans the 110 waiting posts between 07:00 and 22:00 Toronto with the same spacing, keeps the other 1,980 dates, and stops, changing nothing, if the last post would fall after the pilot start. The latest first time that fits is about **December 10, 20:00 Toronto** (the 110 posts need about 24 waking hours). Expected: `moved` 110, `queue_paused` true, `photo_openers_missing_image` 0 before resuming. Resuming stays the founder's decision. Gate 4 runs this sequence: `docs/sp-act-001/media/GATE-4-PRODUCTION-PLAN.md`.

## 10. Open controlled registration

**This opens Splitpost to new members on Production.** Run it after the smoke test, when you want registration open; a later day is fine. PR #265 must already be merged and deployed, so new members get the approved first run.

* **Where:** SQL Editor.
* **Paste:** `10-open-registration.sql`. It checks steps 2 to 8 first, then opens the launch gate if closed and unpauses registration if paused. Capacity stays 103, 50, 25. It does not set the pilot start.
* **Expected:** `external_access_approved` true, `registration_paused` false, caps 103, 50, 25.
* **Then:** open a referral link `https://app.splitpost.ca/register/<code>` in a private window: the four documents show their new versions, and the form is offered.
* **Emergency pause:** `select ops.set_registration_settings('founder', 'EMERGENCY PAUSE: <reason>', true);` (or untick Registration in Control Center). Hard stop: `select ops.set_external_access('founder', false);`.

## 11. LAST STEP: set the pilot start

The formal 60-day pilot measurement starts **2026-12-12 00:00 America/Toronto**, simulation day 1. A future time is accepted; it is fixed once reached and can be changed until then. Run this before that moment.

* **Where:** SQL Editor.
* **Paste:** `11-pilot-start.sql`.
* **Expected:** `pilot_starts_at` 2026-12-12 05:00:00+00 (00:00 Toronto), `events` 1.
* **Stop if:** `STOP:`: the time has passed or a different start is set. Tell Claude.

## Later: automatic referral confirmation (not part of this session)

Leave `referral_auto_confirm` off during this session. Turning it on needs, in order: the Rewards Rules wording in `policy-drafts/REFERRAL-AUTO-CONFIRMATION.md` published as the next Rewards Rules version and required in the same sitting (RELEASE-GOVERNANCE rule 6; Claude prepares the release when asked), rewards not paused, then the switch in Control Center and the one-time reconciliation. Every step is in `REFERRAL-ACTIVATION.md`.

## After the session (Claude does this)

* Record in a PR: `config/member-production-policies.json` (the new required versions), the F8 row in `docs/LEGAL-GOVERNANCE.md` section 7, the run log in `docs/MEMBER-PRODUCTION.md`, and R2.1, R2.F1 and the start date in `IMPLEMENTATION-REGISTER.md`.
* Read the member `check` workflow run (the founder starts it): check 045 reports the new required versions.
* From December 9: read `ops.sample_queue_status` and the shortfall each day you share them, and flag `buffer_low` or failures.

## Regenerating the generated files (Claude does this)

```sh
node scripts/db/owner-session-sql.mjs --start-date 2026-12-12 --not-before 2026-12-09T05:00:00Z
ADMIN_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres scripts/db/owner-session-rehearsal.sh
```

`--start-date` is day 1; seeds fall on the 3 days before it. `--not-before` refuses any post before that instant: give the start of the day after the session (America/Toronto, in UTC). The rehearsal builds a throwaway local copy of the member Production schema, runs every step above, checks each result and drops the database. Step 7b's text and the expected `first_at` name the dates: update them with the start date.

## Outcome (December 11, 2026)

Step 11 as written (December 12, 00:00) was replaced by `owner-session/11b-pilot-start-now.sql`, which sets the start to the moment it runs and refuses once a start is reached or registration is open; the founder ran it and then step 10. **Pilot start December 11, 2026, 11:32 Toronto; end February 9, 2027, 11:32.** The simulation's content dates (day 1 December 12) are unchanged. Record: [PILOT-LAUNCH-RECORD.md](PILOT-LAUNCH-RECORD.md).
