# SP-UX-003: Production technical acceptance

**Status: technically accepted and deployed to member Production** (founder,
December 6, 2026). Final Production verification at
**2026-12-06T01:41:53.425794+00:00**.

Two operational validations stay open until the founder confirms them (section 3).
They are checks on real members, not development work, and they don't hold the
acceptance back.

## 1. Release trail

| Step | Evidence |
|---|---|
| Staging release and acceptance | Staging database deploy [run 47570021723](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47570021723); the four hosted acceptance checks passed |
| Release into `main` | PR #219, `0f695ce`: frontend, Privacy Notice 1.2-interim, Rewards Rules 1.3-interim |
| Plan, backup, apply, check | Plan [run 47577594199](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47577594199) (#51); backup confirmed; apply [run 47580360636](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47580360636) (#52); check [run 47582510283](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47582510283) (#53) |
| Release record (PR-C) | PR #221: `appliedThrough` 20270118100000; the Discover D7 entries removed from `config/rpc-ahead-of-production.json` |
| Policy effective dates | PR #222: both texts effective December 5, 2026 (section 4) |
| Policy requirements, `follow_lists_public`, final verification | Founder, SQL Editor and Control Center (`PRODUCTION-VERIFICATION.md` section 4, steps 4 to 6) |

## 2. Confirmed in the final verification (founder)

* 75 migrations applied, latest 20270118100000.
* `reading-v3` approved and in force with every D1 parameter.
* `loyalty-eb2-a` approved and in force.
* Rewards consolidated; the legacy handover is preserved.
* Points earning and bonuses stay active (never paused during the release).
* Privacy Notice 1.2-interim and Rewards Rules 1.3-interim required; Terms of
  Service and Community Standards stay at 1.0-interim.
* An updated policy acceptance recorded through the in-app step (source `in_app`).
* Effective dates corrected to December 5, 2026 and verified live.
* `follow_lists_public` on, with an audited founder activation event.
* `profile_covers`, `profile_reposts` and `post_viewer_counts` on.
* Goal-based Discover on.
* Advertising and paid AI classification stay off.
* Two qualified referral awards recorded after the handover, 10 points each,
  pending review.

## 3. Open operational validations

| Validation | What confirms it | Status |
|---|---|---|
| External member sign-in recovery | A member other than the founder, held at the policy screen during the incident (section 4), reloads, sees both documents with "Accept and continue", accepts and reaches Home. One `in_app` row per document (privacy 1.2-interim, rewards 1.3-interim) in `ops.policy_acceptances` | **Open** |
| Registration after the policy update | A real invitee registers through a referral link; `/register/<code>` lists Privacy 1.2-interim and Rewards 1.3-interim; four `registration` rows in `ops.policy_acceptances`; the membership is granted and the referral attributed | **Open** |

No test accounts are created on Production for either. Both are confirmed from
real use and recorded here and in `docs/MEMBER-PRODUCTION.md`.

## 4. Incident: published and required policy versions did not match

**What members saw.** An existing member signing in got **Updated Splitpost
policies** with "Splitpost's documents are being updated. Please reload this page
in a few minutes." and no way to accept or continue.

**Cause (confirmed in the code).** PR #219 deployed the app with Privacy Notice
1.2-interim and Rewards Rules 1.3-interim at 21:47 UTC on December 5, while member
Production still required 1.1-interim and 1.2-interim. Then:

* A member who owed an acceptance had outstanding documents
  (`public.app_my_policy_status`), but the app can only offer the versions it
  publishes. When those differ from the required ones it shows the reload
  message and records nothing (`src/app/policyUpdate.tsx`, the `matches` test).
  Safe, but no way through.
* Registration sends the versions the app publishes (`policies_accepted`), and
  the sign-up hook requires exactly the required ones (`ops.policies_accepted`),
  so new sign-ups were refused for the same period. Whether anyone tried is not
  known.
* Members who had already accepted the required versions were not affected.

**Why the window was long.** The release order put the requirement "straight
after" the deploy, minutes apart (`PRODUCTION-VERIFICATION.md` section 4). The
schedule moved step 4 to the next day, so the mismatch window became hours.
Nothing in the checks flagged a release whose published versions differ from the
required ones.

**Resolution.** The founder ran step 4 (`ops.set_policy_requirements` with
privacy 1.2-interim and rewards 1.3-interim) on December 5, Ontario time, before
the final verification. Nothing was bypassed: no acceptance was recorded for
anyone, and members accept the documents themselves. The effective dates moved
to December 5 (PR #222) because the effective date is the day both are required.
Points earning was never paused.

**Impact.** Sign-in for members owing an acceptance, and new registrations, from
the deploy until step 4. No data loss, no balance change, no acceptance recorded
in anyone's name.

## 5. Safeguard for later releases

* **Rule** (`docs/RELEASE-GOVERNANCE.md`, rule 6): a release that changes a
  required member document's version publishes the text and requires it in the
  same sitting, the requirement minutes after the deploy is verified live. If the
  requirement can't follow at once, the new text stays out of the release.
  The procedure in `docs/policies/PUBLISHING.md` says the same.
* **Check, in the existing verification:** right after the deploy and after the
  requirement, `versions_match` from the read-only query in
  `docs/policies/PUBLISHING.md` must be true.
* **Product fix, on the backlog** (`docs/BACKLOG.md`, "Serve the required policy
  version"): the app keeps the previous texts (already archived in
  `docs/policies/interim-1.0/archive/`) and offers whichever version the database
  requires, so the deploy and the requirement can happen in either order with no
  window at all. Not part of SP-UX-003.

No new workflow or approval gate was added.
