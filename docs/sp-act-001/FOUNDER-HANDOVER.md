# SP-ACT-001 founder handover: making Splitpost operational

Prepared December 7, 2026. This is the single list of what is done, what is left for the founder, and in what order. The detailed steps live in `OWNER-SESSION.md` and `REFERRAL-ACTIVATION.md`; this page does not repeat them.

## 1. Where things stand

| Item | Status | Evidence |
|---|---|---|
| SP-ACT-001 database release (eight migrations, 20270119000000 to 20270124200000) | **Applied and verified on member Production** | plan run 47861140167, apply run 47867291578, check run 47873289386: nothing pending, member checks passed, 0 skipped, 4 held. Recorded in #264 |
| Referral automation release (20270124300000) | **Applied and verified on member Production**; automatic confirmation off | plan run 47890696375 (exactly 20270124300000), apply run 47922490206: every migration applied, check 095 and all member checks passed, 0 skipped, 4 held. One earlier attempt was cut off by the CI time limit and one was stuck in GitHub's queue; neither reached Production |
| Automatic referral confirmation (`referral_auto_confirm`) | **Off.** Stays off until section 4's prerequisites are met | Created off by the migration; only the founder can turn it on |
| Policy texts (Terms 1.1, Privacy 1.3, Rewards 1.4 interim, effective December 8) | Published (#259, December 7). **Not yet required**: that is owner session step 2c | `docs/sp-act-001/OWNER-SESSION.md` step 2 |
| Onboarding correction and profile refinement | **One frontend release, PR #265, ready for the founder to merge** (it carries #266) | Section 3 |
| Acceptance reconciliation | Recorded (#262): automated hosted run 47741924706 passed; rows 6 and 11 now covered by automated end to end tests (#263); nothing untested is marked passed | `docs/sp-act-001/ACCEPTANCE-PACKAGE.md` section 12 |
| Owner session SQL files | Ready, rehearsed 42 of 42 on a stand-in database; pre-checks account for the referral migration | `docs/sp-act-001/owner-session/` |
| CI time limits | #267 raises the throwaway verify limit 30 to 45 minutes and the browser job 25 to 35 (CI only) | Root cause: the verify job grew from 17 to 26 minutes over December 5 to 7 |

Production feature switches `focus_areas`, `member_preferences` and `creator_profiles` are **on** (checks 060, 061 and 067 in apply run 47867291578), so new members get the full first run below.

## 2. Founder actions, in order

Do them in this order. Each links to the exact steps.

1. **Merge PR #265** (onboarding and profile release). Merging deploys it to `app.splitpost.ca`. Do this before registration opens (step 5 below) so the first members see the new first run. After the Vercel deployment is Ready, open `https://app.splitpost.ca/app/u/<your username>` and check the camera buttons and Edit profile appear on your own profile.
2. **Owner session, December 8** (`OWNER-SESSION.md`, about 60 minutes, SQL Editor of project `brfdqkondnnzsguailcc`):
   * Step 1, `01-prechecks.sql`: `latest` 20270124300000, `referral_auto_confirm_released` true, `switches.referral_auto_confirm` false.
   * Step 2b to 2d: verify the published texts live, run `02-policy-requirements.sql` (`versions_match` true), accept in the app.
   * Step 3: Registration funnel on in Control Center, then `03-funnel-check.sql`.
   * **Step 4, the official Splitpost account:** choose the mailbox and domain first (for example `ops` and `splitpost.ca`), replace them on the EDIT lines, run `04a-create-accounts.sql` (23 accounts) then `04b-official-account.sql` (`@splitpost`, one welcome post).
   * **Step 5, the 22 sample creators:** `05-provision-sample-creators.sql` (22 rows, active, sign-in disabled).
   * **Step 6, the 2,112 approved posts:** `06-content-1.sql` to `06-content-5.sql`, one at a time (`queued_total` 440, 1056, 1364, 1980, 2112).
   * **Step 7, the publishing schedule:** `07a-cron-jobs.sql`, then `07b-resume-queue.sql`. **Must finish before December 9, 06:50 Toronto**, when the first post is due.
   * Step 8: `08-capacity.sql` (103, 50, 25). Send the row to Claude.
   * Step 9: `09-smoke-test.sql` (every value true), the in-app checks, and **9c, the Supabase Auth settings** (Allow new users to sign up on, Confirm email on, Site URL and redirect, Resend SMTP). Staging registration failed on December 7 until sign-ups were allowed.
3. **Registration reopening:** owner session **step 10**, `10-open-registration.sql`, after the smoke test and after #265 is live. Then open a referral link in a private window and check the form.
4. **Pilot start:** owner session **step 11**, `11-pilot-start.sql`, before December 12, 00:00 Toronto (`pilot_starts_at` 2026-12-12 05:00 UTC).
5. **Send Claude the outputs** of steps 1, 8 and 9. Claude records them (policies config, capacity row, run log).

## 3. Onboarding and profile release (PR #265)

New member first run, exactly in this order on Production:
1. four Splitpost welcome screens (locked wording and illustrations);
2. Name;
3. "What brings you to Splitpost?" (Learn and explore, Connect with people, Create and share);
4. "What are you into?";
5. "What matters to you right now?" (optional, the Human Needs Matrix);
6. creator information, only after "Create and share";
7. "Let's put a face to your name." (optional profile picture, Skip for now, I'll do this later);
8. Discover, or the page they joined from.

* Completed onboarding never repeats, on any device: completion is read from the existing profile and profile details (`app_own_profile`, `app_my_profile_details`), with no new backend. A picture added on another device skips the photo step.
* Profiles follow the approved hierarchy: cover and picture, name and username, disclosures, bio, topic chips, follower and following counts, actions (Follow, Join Clique, Share; Edit profile for the owner), More about me, Posts and Reposts.
* Photo discoverability: camera buttons on the member's own picture and cover, an "Add profile picture" action when there is none, the "Profile picture" sheet (mobile) and dialog (desktop). A new picture shows at once on the profile, post cards, Clique strip and composer.
* The used link page no longer says "Press Continue".
* Tests: unit 1,905 passed; script tests 555 passed; the real backend browser journeys pass in CI, including the avatar journey proving propagation without a page load.
* Visual evidence: `welcome-comparison.png` (welcome screens) and `profile-comparison.png` (profile states), sent in the conversation. Impact register: `docs/sp-act-001/PROFILE-IMPACT-REGISTER.md`.

**Deferred or limited (no backend added):**
* Intended audience ("Who I create for", "Who would you like to reach?") and faith and values background: deferred, as the founder accepted.
* "What shapes my perspective" and "What I hope to help you achieve" never show publicly: the database keeps creator background, description and outcomes private (migration 20270108000000). Showing them needs a privacy decision and backend work.
* Other members see a changed picture on their next load (no live sync).

## 4. Turning on automatic referral confirmation (later, founder only)

Follow `REFERRAL-ACTIVATION.md`. Prerequisites, all required:
1. 20270124300000 applied (pre-check `referral_auto_confirm_released` true).
2. The Rewards Rules describe it: publish the approved wording in `policy-drafts/REFERRAL-AUTO-CONFIRMATION.md` as the next Rewards Rules version **and require it in the same sitting** (RELEASE-GOVERNANCE rule 6). Today's texts say every referral is approved after a review. This publication has not been prepared as a release yet; ask Claude when you want it.
3. Rewards not paused.

Then: Control Center, Switches, Automatic referral confirmation on with a reason; run the one-time reconciliation; review anything kept for review.

## 5. Expected results after the session

* `01-prechecks.sql` before, `09-smoke-test.sql` after: every value true; cron jobs `sample-publishing` and `registration-funnel-retention` active.
* `https://app.splitpost.ca/app/u/splitpost`: the official account and its welcome post.
* `https://app.splitpost.ca/app/u/rosacooks`: Rosa Delgado with "Sample creator, run by Splitpost".
* From December 9, 06:50 Toronto: sample posts publish on schedule. Monitor with `select * from ops.sample_queue_status order by topic;`.
* After step 10: a referral link opens the registration form with the four current documents.

## 6. Genuine blockers

* None technical for the owner session.
* Founder choices still needed: the mailbox and domain for the 23 managed accounts (step 4), and the timing of steps 10 and 11.
* If the session runs past December 9, 06:50 Toronto, step 6 or 7 stops with `already due`: Claude regenerates the content for a later start date first.
