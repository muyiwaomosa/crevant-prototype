# Publishing the member documents

Status: **prepared, not active.** Nothing here publishes a document or changes registration. `POLICIES_PUBLISHED` is `false`, and the database requires no version.

The four member documents are the Terms of Service, the Member Privacy Notice, the Community Standards and the Rewards Rules. The app publishes the Interim Early Access Policies v1.0 (`1.0-interim`, PR #167), from these files:
* `interim-1.0/TERMS-OF-SERVICE.md`;
* `interim-1.0/MEMBER-PRIVACY-NOTICE.md`;
* `interim-1.0/COMMUNITY-STANDARDS.md`;
* `interim-1.0/REWARDS-RULES.md`.

Each is named in `src/public/policies/registry.ts` and `approved.ts`. A later set means changing those paths in a reviewed PR. Until #167 is merged, the files don't exist here and nothing can be published. The v0.1 drafts in this folder are never published.

## What is in place

**In the app** (`src/public/policies`):

* **One switch.** `POLICIES_PUBLISHED` in `src/public/policies/published.ts`, re-exported by `src/public/auth/RegisterPage.tsx`. While it is `false`:
  * no policy page exists;
  * registration on `app.splitpost.ca` stays closed;
  * no policy text is in the app's bundle (checked by a production build with the switch off and on).
* **The text is the file, as written.** Once published, each page renders its file from this folder exactly as written: its title, any label such as "Interim" or "Not legally reviewed", and every section.
* **The version and date come from the text.** They are read from the file's own header line, for example `Version: 1.0-interim | Effective date: 2026-12-01`. Nothing is hard-coded.
* **What makes a file publishable:**
  * a version of 1.0 or later, optionally labelled (`1.0-interim`), and not marked draft. The v0.1 drafts never qualify;
  * an effective date;
  * no unfilled placeholder: any `[FOUNDER TO CONFIRM: ...]`, `[Legal entity name]`, `[Registered address]`, the contact emails, `[Effective date]`, `[Processing locations]`, `[parameter: ...]` or `[Retention period: ...]`.

  All four must be publishable, or nothing is shown and registration stays closed, even with the switch on. The tests fail if the switch is on and any of the four isn't publishable.
* **Pages**, on the member app (and Previews): `/terms`, `/member-privacy`, `/community-standards` and `/rewards-rules`, each with its version and effective date. They are never indexed, and are linked from registration and the member app footer. Until publication these addresses go to `/app` on `app.splitpost.ca`, as today.
* **Registration** (`RegisterPage.tsx`), once published:
  * links each document with its version;
  * requires the box "I have read and agree to the Terms of Service, the Community Standards and the Rewards Rules, and I have read the Member Privacy Notice." The wording is a placeholder until it is approved (version `policies-v1`, `POLICY_ACCEPTANCE_WORDING`); new wording needs a new version;
  * sends `policies_accepted: {wording, terms, privacy, standards, rewards}`, with each version as its file states it, beside `adult_attested`, as the 18+ confirmation does.

**In the database** (migration 20261229000000, inactive until the founder sets the versions):

* `ops.policy_requirements` holds the versions a new member must accept: all four, or none. Today there are none. The versions take the same form as the files' (`1.0`, `1.0-interim`), never 0.x. The founder sets them in the SQL Editor with `ops.set_policy_requirements`, and every change is recorded in `ops.policy_requirement_events` (append-only).
* **Sign-up.** While versions are required, the account creation hook refuses a sign-up without acceptance of exactly those versions and a wording version. The app then shows "Please accept the current Splitpost terms and policies."
* **Membership.** While versions are required, a trigger on `ops.member_access` refuses every new membership, whatever path grants it, unless the account accepted them. Only the launch founder is exempt.
* **The record.** Before the membership is granted, the acceptance is recorded in `ops.policy_acceptances`:
  * the member;
  * each document and its version;
  * the wording shown;
  * `accepted_at`, the time of the sign-up the hook accepted;
  * `recorded_at`.

  The records are never edited, and are removed only with the account. The user metadata only carries the acceptance from the form to the server. A refused claim leaves nothing behind.
* Nothing changes while no versions are required. Existing members accept a later required version in the app (20261231200000, below).

## Publishing, in order

1. **Merge and apply 20261229000000** on member Production, with the normal reviewed apply. It is independent of the held migrations (`docs/MEMBER-PRODUCTION.md`, independent migrations), and it changes nothing until step 4. Staging receives it as usual.
2. **Merge PR #167, then fill every `[FOUNDER TO CONFIRM: ...]`** in the four interim files, including the effective date, in a reviewed PR. While any file still says FOUNDER TO CONFIRM, nothing is shown and a test fails if the switch is on. On its own this publishes nothing.
3. **The one-line flip, reviewed:** `export const POLICIES_PUBLISHED = true` in `src/public/policies/published.ts`. If approved acceptance wording differs from the placeholder, change it in the same PR with a new `POLICY_ACCEPTANCE_WORDING`. Update the status table in `README.md`. Then deploy `main` to `app.splitpost.ca`.
4. **Require the same versions in the database**, in the SQL Editor for `brfdqkondnnzsguailcc`, right after the deploy. Use the versions exactly as the four files state them:

   ```sql
   select ops.set_policy_requirements('founder', '1.0-interim', '1.0-interim', '1.0-interim', '1.0-interim', 'Interim Early Access Policies v1.0 published');
   ```

   The arguments are Terms, Privacy, Standards, Rewards. If they don't match the files, every sign-up is refused. That is safe, but registration stays shut until they match.
5. **Check.**
   * The member `check` workflow's check 045 reports "required {...}".
   * In a private window, `/register/<code>` shows the four links with their versions, and each page shows its text.
   * The smoke test (`docs/EARLY-ACCESS-ACTIVATION.md`, section c) shows four rows in `ops.policy_acceptances` for the test account.

**A later version:** update the file, with its new version line, and deploy. Then set the new versions (step 4) **in the same sitting, minutes after the deploy is verified live** (`docs/RELEASE-GOVERNANCE.md`, rule 6). New sign-ups accept the new versions, and earlier acceptances stay tied to the versions they saw.
* **Until both match, access is blocked.** Members who owe an acceptance see the reload message and cannot continue, and every sign-up is refused, because registration sends the published versions and the hook requires the stored ones. On December 5, 2026 the requirement was scheduled for the next day and this held members out for hours (`docs/sp-ux-003/PRODUCTION-ACCEPTANCE.md`, section 4). If the requirement can't follow at once, leave the new text out of the release.
* **Check that they match**, right after the deploy and again after step 4 (read-only; put the versions the app publishes in the literal):

  ```sql
  select ops.required_policies() as required_now,
         ops.required_policies() = '{"terms":"1.2-interim","privacy":"1.10-interim","standards":"1.0-interim","rewards":"1.5-interim"}'::jsonb as versions_match;
  ```

  After the deploy and before step 4, `versions_match` is false: that is the window, and it should last minutes. After step 4 it must be true.
* **Existing members** (20261231200000, Terms section 14) see **Updated Splitpost policies** before anything else in the app:
  * it lists each document whose required version they haven't accepted, with its "What changed" section;
  * they accept, or sign out, or delete their account from account settings;
  * `public.app_accept_current_policies` records exactly the required versions, with source `in_app` and wording `reaccept-v1`, in `ops.policy_acceptances`;
  * if the app's published versions and the required ones differ (the minutes between deploying and requiring), the page asks them to reload and records nothing.

**To stop requiring them** (for example, to roll back the publication), run `select ops.set_policy_requirements('founder', null, null, null, null, '<reason>');`. The change is recorded, and every acceptance is kept.

## The permanent safeguard: the app offers the required version (SP-ACT-001 R1.9)

The incident of December 5, 2026 (`docs/sp-ux-003/PRODUCTION-ACCEPTANCE.md`, section 4): the app was deployed with new texts while the database still required the earlier ones. The app offered only the versions it published, so members owing an acceptance saw the reload message with no way on, and sign-ups were refused, until the requirement followed.

What the app does now (`src/public/policies/served.ts`):

* It reads the versions the database requires: `app_my_policy_status` (the update step), `app_joining_status` (finishing joining) and, for visitors, `app_required_policies` (registration, 20270120000000).
* For each document it offers exactly the required version: the current text, or an earlier published one kept in `docs/policies/interim-1.0/archive/<current file name>-<version>.md`. Earlier texts are loaded only when needed, and each version has its own address (`/rewards-rules/1.3-interim`), which registration and the update step link to.
* **Deploy before the requirement** (the safe order): the new app keeps offering the earlier version while it is required, then the new one as soon as step 4 runs. No window.
* **Requirement before the deploy:** an app without the required text offers nothing and asks for a reload ("documents are being updated"); nothing is sent that the database would refuse. Once the new app is live, reloading shows the required version.
* If the requirement changes while a page is open, the database refuses the earlier versions (`versions_changed`, or the hook), and the page shows the new versions, unaccepted, to be read and accepted. Nothing is ever accepted on a member's behalf: the versions sent are always the ones shown.
* Before 20270120000000 is applied, registration offers the published versions, as before.

What a later version's PR must do (CI enforces it: `node scripts/check-policy-versions.mjs`, also in `npm test`):

* **Keep the text still required.** Copy the current file, unchanged, to `archive/<current file name>-<version>.md` before replacing it. The check fails if any version member Production requires (`config/member-production-policies.json`) or any migration can require (a literal `ops.set_policy_requirements` call or `ops.policy_requirements` row) has no text in the bundle, if an archived file's header doesn't state the version its name says, or if it isn't publishable.
* **After step 4,** record the new versions in `config/member-production-policies.json`, in the PR that records the run (like `appliedThrough`). Until then the earlier text must stay in the archive; it can stay after, too.

With this in place the deploy can safely come first, and step 4 can follow later without members or sign-ups being blocked; until step 4 runs, members keep accepting the earlier texts. Keep doing step 4 in the same sitting regardless, so the new texts take effect when published. Until 20270120000000 is applied on member Production and this is verified live there, the same-sitting rule applies exactly as written above.

## Known limits (for the founder and counsel)

* **Email invitations.** Founder email invitations (`ops.invitations`, and BL-009 when it is released) skip the hook's link checks. While versions are required, such an invitee gets an account but is refused membership. On member Production that path has no invitations, and BL-009 is held. Releasing BL-009 needs an acceptance step for invitees.
* **Deletion.** An acceptance record is deleted with its account, like the 18+ record (`ops.age_attestations`). If counsel wants acceptance kept after deletion, that is a retention decision to add to the deletion register.
