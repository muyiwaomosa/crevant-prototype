# Publishing the member documents

Status: **prepared, not active.** Nothing here publishes a document or changes registration. `POLICIES_PUBLISHED` is `false`, no document is approved, and no version is required by the database.

The four member documents are the Terms of Use, the Member Privacy Notice, the Community Standards and the Rewards Rules. They are drafts at v0.1 (`README.md`), and they are published only after counsel's answers (`LEGAL-REVIEW-QUESTIONS.md`) and the founder's approval.

## What is in place

**In the app** (`src/public/policies`):

* `approved-policies.json` gives each document's approved version and effective date. Today every entry is `null`.
* `text/<key>.md` holds each approved text, exactly as approved. Today there are none. The drafts in this folder are never bundled.
* A document counts as approved only when it has a version of 1.0 or later, a date and a text. Its text must also carry no draft marker: the draft banner, "Review note", "PROPOSED", or any placeholder such as `[Legal entity name]` or `[parameter: ...]`. Otherwise it is treated as not approved and gets no page.
* Each approved document is served at its own address on the member app: `/terms`, `/member-privacy`, `/community-standards` and `/rewards-rules`. A page shows the version and effective date, and is never indexed. Until a document is approved, its address goes to `/app` on `app.splitpost.ca`, as today.
* **Registration** (`src/public/auth/RegisterPage.tsx`) opens on `app.splitpost.ca` only when `POLICIES_PUBLISHED` is `true` *and* all four documents are approved. Once open, it does three things:
  * it links each document with its version;
  * it requires the box "I have read and agree to the Terms of Use, the Community Standards and the Rewards Rules, and I have read the Member Privacy Notice." That wording is a placeholder for counsel (version `policies-v1`, `POLICY_ACCEPTANCE_WORDING`); new wording needs a new version;
  * it sends `policies_accepted: {wording, terms, privacy, standards, rewards}` with the sign-up, beside `adult_attested`, as the 18+ confirmation does.
* The member app footer links the documents once they are published.

**In the database** (migration 20261229000000, inactive until the founder sets the versions):

* `ops.policy_requirements` holds the versions a new member must accept: all four, or none. Today there are none. The founder sets them in the SQL Editor with `ops.set_policy_requirements`, and every change is recorded in `ops.policy_requirement_events` (append-only).
* **Sign-up.** While versions are required, the account creation hook refuses a sign-up without acceptance of exactly those versions and a wording version. The app shows "Please accept the current Splitpost terms and policies."
* **Membership.** While versions are required, a trigger on `ops.member_access` refuses every new membership, whatever path grants it, unless the account accepted them. Only the launch founder is exempt. The acceptance is recorded first in `ops.policy_acceptances`:
  * the member, each document and version, and the wording shown;
  * `accepted_at`, the time of the sign-up the hook accepted;
  * `recorded_at`.

  The records are never edited, and are removed only with the account.
* Nothing changes while no versions are required. Existing members aren't affected. Asking them to accept a later version is a separate decision.

The user metadata only carries the acceptance from the form to the server. The record is the server's, written when membership is granted, and a refused claim leaves nothing behind.

## Publishing, in order (after counsel and the founder approve)

1. **Merge and apply 20261229000000** on member Production, with the normal reviewed apply. It is independent of the held migrations (`docs/MEMBER-PRODUCTION.md`, independent migrations). It changes nothing until step 3. Staging receives it as usual.
2. **The publication PR, reviewed.** It must:
   * add the four approved texts as `src/public/policies/text/terms.md`, `privacy.md`, `standards.md` and `rewards.md`, exactly as approved, with the placeholders filled in and no reviewer notes;
   * set each entry in `approved-policies.json` to `{"version": "1.0", "effectiveDate": "YYYY-MM-DD"}`;
   * set the acceptance wording counsel approved (`RegisterPage.tsx`; a new wording also needs a new `POLICY_ACCEPTANCE_WORDING`);
   * set `POLICIES_PUBLISHED = true`;
   * update the status table in `README.md`.

   The tests fail if the flag is on without all four approved texts, or if a text still looks like a draft.
3. **Require the same versions in the database**, in the SQL Editor for `brfdqkondnnzsguailcc`, right after the deploy:

   ```sql
   select ops.set_policy_requirements('founder', '1.0', '1.0', '1.0', '1.0', 'Member documents v1.0 published (counsel approved <date>)');
   ```

   The versions must match `approved-policies.json`, otherwise every sign-up is refused. That is safe, but registration stays shut until they match.
4. **Check.** Run the member `check` workflow; check 045 reports "required {...}". In a private window, `/register/<code>` shows the four links with their versions. The smoke test (`docs/EARLY-ACCESS-ACTIVATION.md`, section c) then shows four rows in `ops.policy_acceptances` for the test account.

**A later version:** publish the new text and version (step 2), then set the new versions (step 3). New sign-ups accept the new versions. Earlier acceptances stay tied to the versions they saw.

**To stop requiring them** (for example, to roll back the publication): `select ops.set_policy_requirements('founder', null, null, null, null, '<reason>');` It is recorded, and every recorded acceptance is kept.

## Known limits (for the founder and counsel)

* Founder email invitations (`ops.invitations`, and BL-009 when it is released) skip the hook's link checks. While versions are required, such an invitee gets an account but is refused membership. On member Production that path has no invitations, and BL-009 is held. Releasing BL-009 needs an acceptance step for invitees.
* A record is deleted with its account, like the 18+ record (`ops.age_attestations`). If counsel wants acceptance kept after deletion, that is a retention decision to add to the deletion register.
