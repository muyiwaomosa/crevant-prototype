# SP-ACT-001 owner session: activation on member Production

One sitting, in this order, on **December 8, 2026** (America/Toronto). Member Production is Supabase project `brfdqkondnnzsguailcc`, behind `app.splitpost.ca`.

* **SQL Editor:** https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/sql/new (owner session). Open the file named in the step, copy all of it, paste, Run. The editor shows the result of the last statement.
* **Files:** `docs/sp-act-001/owner-session/`. Each SQL step refuses with a message starting `STOP:` and changes nothing when something before it is missing.
* **Simulation start date: 2026-12-12** (day 1). The 132 opening posts publish on December 9, 10 and 11; day 45 is January 25, 2027. The first post is due on December 9 at 06:50 Toronto, so step 7 must finish before then.
* Time: about 90 minutes, most of it the 23 dashboard accounts.

## Before the session

| Who | What | Done when |
|---|---|---|
| Founder | The Production database workflow has applied the eight SP-ACT-001 migrations (`plan`, backup, `apply`, `check`), with the hosted Auth settings verified first (ACCEPTANCE-PACKAGE section 7) | `check` passed |
| Founder | Choose the mailbox and domain for the aliases, for example `ops` and `splitpost.ca`: one mailbox Splitpost controls (F3). Alias delivery was verified on staging (ACCEPTANCE-PACKAGE section 6); if not, do that first | You know `<mailbox>` and `<domain>` |
| Founder | Decide the media question (ACCEPTANCE-PACKAGE section 11): recommended (a), launch text only | Decision noted to Claude |
| Claude | Push `claude/sp-act-001-policy-publication` and open its PR (Terms 1.1-interim, Privacy Notice 1.3-interim, Rewards Rules 1.4-interim, effective December 8, 2026; earlier texts archived). CI green | PR link sent to the founder |
| Claude | If the session moves past December 8: regenerate the content for a later start date (command at the end) and change the effective date in the PR | New files committed |

## 1. Read-only pre-checks

* **Where:** SQL Editor.
* **Paste:** `01-prechecks.sql`. It only reads.
* **Expected:**
  * `migrations`: `latest` 20270124200000, `sp_act_001_all_eight` true, `held_recorded` empty;
  * `rewards`: `handover_recorded` true, `consolidated_rules_in_force` true, `referral_award_cp_after_handover` 10, `loyalty_config_in_force` loyalty-eb2-a, `reading_rule_in_force` reading-v3. Note `rule_version` and `unified_economy` as shown;
  * `registration`: `total_cap` 103, `daily_cap` 50, `per_referrer_daily_cap` 25, `max_per_referrer_in_a_day` 25 or less. Note `registered`, `places_left` and `paused`;
  * `launch_gate`: `launch_founder_set` true, `gate_trigger_enabled` true. Note `external_access_approved` and `pilot_starts_at`;
  * `policies_required`: terms 1.0-interim, privacy 1.2-interim, standards 1.0-interim, rewards 1.3-interim;
  * `switches.registration_funnel` false, `switches.ads` false, `taxonomy_active` tx-0.2;
  * `official_account_set_up` false, `sample.creators` 0, `sample.queued` 0, `sample.queue_paused` true, `pg_cron_installed` true.
* **Note:** if `registration.paused` is false and `external_access_approved` is true, registration is already open today, and step 9 only sets the pilot start. To keep sign-ups closed until step 9, pause now: `select ops.set_registration_settings('founder', 'SP-ACT-001: paused until the owner session ends', true);`.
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

**2a. Approve and merge.**
* **Where:** the publication PR on GitHub (link from Claude).
* **Do:** read the final texts (changes listed in ACCEPTANCE-PACKAGE section 10), then merge. Merging is the approval, and it deploys `main` to `app.splitpost.ca`.
* **Stop if:** you want a wording change. Tell Claude; do not merge.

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

## 4. Official Splitpost account (F9, R2.1)

**4a. Create the account.**
* **Where:** https://supabase.com/dashboard/project/brfdqkondnnzsguailcc/auth/users, **Add user**, **Create new user**.
* **Do:** email `<mailbox>+official@<domain>`; password: a long random string you do not save anywhere; tick **Auto Confirm User**; Create.

**4b. Set it up.**
* **Where:** SQL Editor.
* **Paste:** `04-official-account.sql`, after replacing `<mailbox>` and `<domain>` on the two lines marked EDIT.
* **Expected:** one row: `username` splitpost, `sign_in_disabled` true, `welcome_post` true, `actions` "published, account_set_up".
* **Stop if:** `STOP:` or "setup refused": the account is not new, not confirmed, or already active. Tell Claude.

## 5. The 22 sample creators

**5a. Create 22 accounts,** exactly as in 4a (Add user, Create new user, random unsaved password, **Auto Confirm User** ticked), one per line:

| Email | Becomes |
|---|---|
| `<mailbox>+sample-art@<domain>` | Noor Haddad, @noorsketches |
| `<mailbox>+sample-books@<domain>` | Elena Petrova, @elenareads |
| `<mailbox>+sample-career@<domain>` | Arjun Bhatt, @arjunatwork |
| `<mailbox>+sample-comedy@<domain>` | Benny Cruz, @bennyjokes |
| `<mailbox>+sample-community@<domain>` | Kofi Asante, @kofihelps |
| `<mailbox>+sample-faith@<domain>` | Daniel Osei, @danielreflects |
| `<mailbox>+sample-family@<domain>` | Tom Fischer, @tomathome |
| `<mailbox>+sample-film@<domain>` | Sam Iqbal, @samwatches |
| `<mailbox>+sample-fitness@<domain>` | Marcus Reid, @marcusmoves |
| `<mailbox>+sample-food@<domain>` | Rosa Delgado, @rosacooks |
| `<mailbox>+sample-gaming@<domain>` | Ayo Adebayo, @ayoplays |
| `<mailbox>+sample-growth@<domain>` | Sofia Rossi, @sofiagrows |
| `<mailbox>+sample-learning@<domain>` | Hannah Okoro, @hannahlearns |
| `<mailbox>+sample-money@<domain>` | Kwame Mensah, @kwamemoney |
| `<mailbox>+sample-music@<domain>` | Jules Moreau, @julesplays |
| `<mailbox>+sample-relationships@<domain>` | Imani Carter, @imanitalks |
| `<mailbox>+sample-sports@<domain>` | Diego Alvarez, @diegoplays |
| `<mailbox>+sample-stories@<domain>` | Ruth Abernathy, @ruthremembers |
| `<mailbox>+sample-style@<domain>` | Camille Laurent, @camillewears |
| `<mailbox>+sample-tech@<domain>` | Lin Zhao, @linfixes |
| `<mailbox>+sample-travel@<domain>` | Aiko Tanaka, @aikowanders |
| `<mailbox>+sample-wellness@<domain>` | Grace Mwangi, @gracewell |

**5b. Provision all 22 at once.**
* **Where:** SQL Editor.
* **Paste:** `05-provision-sample-creators.sql`, after replacing `<mailbox>` and `<domain>` on the two EDIT lines. Names, usernames, bios and topics come from `content/PERSONAS.md`.
* **Expected:** 22 rows, each `active` true, `publishing_paused` false, `sign_in_disabled` true.
* **Stop if:** `STOP: ... not found` or `not confirmed`: the message lists the addresses. Fix them in the dashboard and run the file again. Nothing was provisioned.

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

## 9. FINAL STEP: open member registration and start the pilot

**This opens Splitpost to new members on Production.** Run it only when you want registration open. It can be run on a later day (for example December 12, simulation day 1) without changing anything above.

* **Where:** SQL Editor.
* **Paste:** `09-open-registration.sql`. It checks steps 2 to 8 first, then opens the launch gate if closed, unpauses registration if paused, and sets the formal pilot start to now if it is not set. Capacity stays 103, 50, 25.
* **Expected:** `external_access_approved` true, `registration_paused` false, `pilot_starts_at` set, caps 103, 50, 25.
* **Then:** open a referral link `https://app.splitpost.ca/register/<code>` in a private window: the four documents show their new versions, and the form is offered.
* **Emergency pause:** `select ops.set_registration_settings('founder', 'EMERGENCY PAUSE: <reason>', true);` (or untick Registration in Control Center). Hard stop: `select ops.set_external_access('founder', false);`.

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
