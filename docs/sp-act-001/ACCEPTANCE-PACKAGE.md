# SP-ACT-001 consolidated staging acceptance package

December 6, 2026. This package follows the founder decisions F1 to F13 ([DECISIONS.md](DECISIONS.md)). It is the single path from today's staging to member Production. It opens no new workstream, adds no new gate and starts no new assessment.

The rule for who does what:
* **Claude** runs every check that needs only the repository, CI or a throwaway database.
* **The founder** does three kinds of step:
  * hosted user experience validation;
  * protected database approvals (staging and Production);
  * material decisions.

Real payments, withdrawals, redemption, live advertising and paid product AI stay disabled throughout.

## 1. Where things stand

| Area | State |
|---|---|
| Release 1 to 3 code (R1.1 to R1.10, R2.2 to R2.5, R2.8, R2.9, R3.1 to R3.4) | On `staging`, CI green |
| F13 founder identifiability, viewed-state safeguard fix | Built and tested, going into `staging` (section 9) |
| Production release record on staging (F4) | Reconciled: staging now matches what member Production has (section 4) |
| Content (2,112 posts) | Approved under F2 delegation; no start date yet (F5) |
| Policy texts | Final changes ready for the consolidated publication approval (F1, section 10) |
| Staging database | Not yet applied: the 7 SP-ACT-001 migrations are pending there |
| Member Production | 75 migrations, through `20270118100000`; nothing pending, 4 older ones held |

## 2. Founder decisions in this package

1. **Approve the final policy texts for publication.** These are the F1 changes, listed in section 10. Approval is given at the publication sitting.
2. **Media for sample content.** All 2,112 posts are text only. Section 11 sets out the choice.

No other decision is open. Everything else in this package is either done or a procedure step.

## 3. The path to member Production, in order

| Step | Who | What | Evidence |
|---|---|---|---|
| 1 | Claude | Merge the staging reconciliation (F4) and the F13 and safeguard changes into `staging` | PRs green, squash merged |
| 2 | Claude (standing staging authorization, [RELEASE-GOVERNANCE.md](../RELEASE-GOVERNANCE.md)) | **Deploy database to staging**: run `plan` then `apply` from the staging tip, as in [STAGING-APPLY.md](STAGING-APPLY.md) section 1. Expect exactly the eight migrations in section 4 | Workflow runs |
| 3 | Claude | The autonomous checks in section 5 (group A), against the staging tip | Recorded in section 12 |
| 4 | **Founder** | Hosted staging validation: section 5, group B (about 45 minutes, phone and laptop). For F3, first verify alias delivery and set up one sample creator (section 6) | P0 to P2 notes to Claude |
| 5 | Claude | Fix anything found: a reviewed PR into `staging`, then back to step 2 only if a migration changed | |
| 6 | **Founder** (protected approval and authorization) | **Production release**. Claude opens the `staging` to `main` release PR in the established PR-A pattern. The founder authorizes it in writing. Then, on member Production: `plan`, today's backup confirmed, `apply`, `check`, with the hosted Auth settings verified first (section 7) | Workflow runs, PR-C record |
| 7 | **Founder** | **Policy publication sitting**, per `policy-drafts/PUBLICATION-PLAN.md`: merge the publication PR, set the requirements, and in the same sitting turn on `registration_funnel` (F6) | Audited switch event |
| 8 | **Founder** | Official account on Production with the existing audited procedure (F9, R2.1). Then create the 22 sample accounts (section 6) | `social.official_account`; 22 rows in `ops.sample_queue_status` |
| 9 | **Founder** | Registration count verification (F8, section 8) before any change to the capacity settings | Result recorded in `docs/LEGAL-GOVERNANCE.md` section 7 |
| 10 | **Founder** | **Set the simulation start date** (F5): after steps 6 to 8, with the opening posts and at least 14 days loaded. Claude then fills in `start_date` and runs the loader with the founder, and the queue resumes | `ops.sample_queue_status` buffer |

The 45-day programme runs in full from the start date: 6 opening posts per creator, then 2 a day for 45 days. Nothing is shortened if the start moves.

## 4. Production migration reconciliation (F4)

**Actual member Production state.**

| Evidence | Result |
|---|---|
| Plan run [47577594199](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47577594199) (#51, `0f695ce`) | Listed exactly `20270118000000` and `20270118100000` to push |
| Apply run [47580360636](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47580360636) (#52) | Applied both, backup confirmed |
| Check run [47582510283](https://github.com/muyiwaomosa/crevant-prototype/actions/runs/47582510283) (#53) | "Not yet applied on member Production: none". Held: only `20261223000000`, `20261224000000`, `20261226000000` and `20261227000000` |
| Founder read-only verification, 2026-12-06T01:41:53Z | 75 migrations, latest `20270118100000` |

No member Production database run has happened since #53.

**What was wrong.** `main` recorded the release correctly in PR #219 and PR-C #221:
* the two migrations moved from the held list to `supabase/members-independent-migrations.txt`;
* `appliedThrough` moved to `20270118100000`;
* the three Discover entries left `config/rpc-ahead-of-production.json`.

`staging` took SP-UX-003 through #218, before that record existed, and never received it. Releasing `staging` unchanged would have:
* listed two applied migrations as held, which the members-subset rule refuses ("a held migration must not already be recorded on member Production");
* compared the frontend against an older Production marker.

**The fix.** The staging reconciliation PR brings into `staging` exactly what `main` gained after the SP-UX-003 staging tree (`2d35614`):
* the release record;
* the policy date correction;
* the docs and the approved content.

Two release lists needed resolving by hand:
* the held list keeps only the SP-ACT-001 migrations;
* the allowlist drops the three applied Discover entries.

Two history-pinned guard tests were extended so later held work counts as "written after the release", in the same way the Wave 2 test already does.

**Genuinely pending for member Production after staging acceptance.** These are all held, approved and SP-ACT-001 only:

| Migration | Items |
|---|---|
| `20270119000000_registration_journey` | R1.6 to R1.8 (`registration_funnel` stays off until the sitting) |
| `20270120000000_required_policy_versions` | R1.9 |
| `20270121000000_sample_creators` | R2.2 to R2.4 (queue created paused) |
| `20270122000000_sample_economics_isolation` | R3.1 to R3.4 |
| `20270123000000_referral_visibility` | R2.9 |
| `20270124000000_founder_reporting_identity` | F13 |
| `20270124100000_creator_insights_thresholds` | Viewed-state safeguard fix (section 9) |
| `20270124200000_rehearsal_acceptance_order` | Row 23 defect fix: the synthetic settlement rehearsal records policy acceptances before membership (a staging and test function that refuses member Production) |

**Stay held, not part of SP-ACT-001:** `20261223000000` and `20261224000000` (waitlist handoff), `20261226000000` (UX-004-05) and `20261227000000` (SP-UX-004).

The release PR moves the eight lines above from the held list to the independent list, keeping a fixture of the hold before it, exactly as #219 did. The Production `plan` must then list exactly those eight. If it lists anything else, stop.

**Reviewed view exception (founder decision, December 7, 2026, option a).** `20270121000000` replaces the two member views `social.listed_members` and `social.visible_members` to add active sample creators. The guard rule "only a function may be replaced" allows exactly this migration and these two views, and nothing else. Review findings:
* each new definition is the earlier one (`20261225000000`) word for word, plus one union branch for active sample creators (`kind = 'sample_creator'`, not retired), with the same three columns;
* in `visible_members` that branch applies the same block and suspension rules as the official account;
* both views stay revoked from public, anon and authenticated (members reach them only through definer functions), and the migration grants nothing and sets no view options;
* `ops.managed_accounts` has row security on and is revoked from every API role.

`scripts/members-workflows.test.mjs` pins these facts, so any change to either view fails the guard again.

## 5. Acceptance checks: who runs what

### Group A: Claude, autonomous (no founder time)

| Check | How | Covers |
|---|---|---|
| CI on the staging tip | App, Database (every migration on a fresh database), Integration (rollback chain), Browser (registration, recovery, onboarding, social journeys at 320, 390 and 1280 px with axe, on local Supabase), Production compatibility, Public site | R1, R2, R3 code paths |
| Full SQL suite on a throwaway PostgreSQL | All of `supabase/tests` and `supabase/tests-local`, including 087 to 093, 730 (sample economics acceptance), 740 and 750 | Database behaviour, isolation, F10 to F13, safeguard |
| Rollback chain | Each SP-ACT-001 rollback test, newest first, then reapply | Reversibility on staging |
| Release list guards | `check-rpc-compat`, `members-workflows`, `members-out-of-order-release`, `check-policy-versions`, approved-migration hashes | F4 lists, frontend against Production |
| Member surface audit | `scripts/db/audit/member-surface-checks.sql` | No new member function beyond the reviewed ones |
| Content | `node scripts/sample-content-check.mjs`; loader dry run with trial start dates | F2 batches load |
| Policy texts | Policy version check; the F1 wording present in all three places | F1 |
| Post-apply plan review | Read the staging `plan` and `apply` logs the founder runs | Step 2 lists exactly the eight |

### Group B: founder, hosted staging

Hosted staging sits behind Vercel login, and the database needs the owner connection, so only the founder can reach it. Use the rows of [STAGING-APPLY.md](STAGING-APPLY.md) section 3, grouped like this:

| Group | Rows | Time |
|---|---|---|
| Registration and recovery on a phone and a laptop | 1 to 9 | 15 min |
| Onboarding and education | 10 to 13, 20, 21 | 10 min |
| Funnel (switch on with a reason first) | 14 | 2 min |
| Sample creator: one account provisioned, followed, read, a small test batch published, badge and About page | 15 to 19 | 10 min |
| Referrals | 22 | 3 min |
| Owner SQL: sample economics acceptance, reporting classes with `founder_activity`, activation measures, insights minimums | 23 to 26 | 5 min |

Rows 10 and 11 are covered by the R1.10 follow-ups now on staging.

**Optional, to save founder time.** A Vercel "Protection Bypass for Automation" secret for the staging project would let Claude run the browser journeys against hosted staging. It is a security setting, so it is your call. Nothing here depends on it.

## 6. Mailbox aliases and sample accounts (F3)

This uses one Splitpost-controlled mailbox, with one plus-addressed alias per creator, and Auto confirm. No individual mailboxes and no new expenditure.

**Verify alias delivery first** (founder, 5 minutes):

1. Choose the mailbox, for example `ops@<splitpost domain>`. It must be on a domain Splitpost controls.
2. From a different account (a personal one), send a test to `ops+sample-test@<domain>`. It should arrive in the `ops` inbox, not bounce, and not land in spam. Some providers need plus addressing turned on; Google Workspace and Microsoft 365 have it on by default.
3. From the Supabase staging dashboard, go to Authentication, Users, **Send password recovery** for a throwaway user created as `ops+sample-probe@<domain>`. The email should arrive at the same inbox. This proves Supabase and Resend deliver to an alias. Then delete the throwaway user.
4. Record "alias delivery verified, <date>, <provider>" in the register (R2.F1). If step 2 or 3 fails, stop and tell Claude. The fallback is a subdomain catch-all, which is a DNS change to review.

**Then, per account,** as in [FOUNDER-REVIEW-PACKAGE.md](FOUNDER-REVIEW-PACKAGE.md) section 3:
* Add user with the alias `ops+sample-<topic>@<domain>`;
* use a generated password that is never stored;
* tick **Auto confirm user**;
* run `ops.provision_sample_creator`.

Staging needs only one or two accounts for acceptance. All 22 come at step 8 on Production.

## 7. Hosted Auth and Resend settings to verify (F7)

Read these values in each dashboard and record them in the register (R1.F1). Do it for staging first, then Production. The app's own cooldown is 60 s (D6, `src/public/auth/emailRecovery.tsx`, `RESEND_COOLDOWN_S`). The hosted limits must allow it.

**Supabase: Authentication, URL Configuration**

| Setting | Expected (staging) | Expected (Production) |
|---|---|---|
| Site URL | `https://splitpost-app-git-staging-crevant.vercel.app` | `https://app.splitpost.ca` |
| Redirect URLs | Includes `<site>/auth/confirm` (the app sends `emailRedirectTo` and `redirectTo` to `/auth/confirm`) | Includes `https://app.splitpost.ca/auth/confirm`; no staging or localhost entries |

**Supabase: Authentication, Sign In / Providers, Email**

| Setting | Expected |
|---|---|
| Email provider | Enabled |
| Confirm email | On |
| Secure email change | On |

**Supabase: Authentication, Emails, SMTP Settings**

| Setting | Expected |
|---|---|
| Custom SMTP | Enabled. Without it, Supabase's built-in sender allows only a few emails an hour and is not for production use |
| Host and port | `smtp.resend.com`, port 465 (or 587) |
| Username | `resend` |
| Password | A Resend API key, sending access only, one per project. Do not record the value |
| Sender email | An address on the domain verified in Resend |
| Minimum interval between emails per user | Record the value. 60 s or less matches the app's cooldown. If it is longer, a resend inside that window is refused by Auth, and the app shows the error |

**Supabase: Authentication, Rate Limits**

| Setting | Expected |
|---|---|
| Rate limit for sending emails (per hour, project-wide) | Record the value. Recommended at least 60 an hour: the daily cap allows 50 registrations, each needing a confirmation and possibly a resend. Failed sign-ups can count against this limit |
| Token verification and sign-up limits | Record. Defaults are fine |

**Resend dashboard**

| Setting | Expected |
|---|---|
| Domain status | Verified (SPF and DKIM records green; DMARC present) |
| Plan and quota | Record the plan. **On the free plan the cap is 100 emails a day and 3,000 a month, sent and received together, and sends over the cap are refused, not queued.** That is enough for the pilot (at most 50 registrations a day). It is the binding limit if registrations, resends and recovery emails ever exceed 100 in one day. An upgrade would be new expenditure, so it is your decision only if needed |
| API keys | One sending-only key per project; no full-access key in Supabase |

## 8. Registration count verification (F8)

Run this read-only query in the member Production SQL Editor (owner session). It changes nothing.

```sql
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
```

**Reading it against D2** (total 103, 50 a day, 25 a day per referrer):
* `total_cap` should be 103, `daily_cap` 50 and `per_referrer_daily_cap` 25. Any other value means the settings changed since D2.
* `places_left` is how many more people can still join. `ops.registration_check` refuses once `registered` reaches `total_cap`, counting every past registration.
* `max_per_referrer_in_a_day` above 25 would mean a limit was exceeded. It should not happen.
* Sample accounts are created outside registration, so they never appear in `ops.registrations` and never use places.

Record the row in `docs/LEGAL-GOVERNANCE.md` section 7, against the pending "Registration count verification for D2" line. If `places_left` is larger than the D2 risk reassessment intended, say so, and the reassessment wording is updated in the same record.

## 9. F10 to F13 and the viewed-state safeguard

* **F10, F11, F12: conform as built.** No code change. The evidence and file references are in [SAMPLE-ECONOMICS.md](SAMPLE-ECONOMICS.md) section 8. Test 092 now pins:
  * no `sim` settlement or qualification function reads sample creator or reporting class data;
  * the refresh writes no qualification itself.
* **F13: `20270124000000_founder_reporting_identity`.**
  * `app_founder_reporting_classes` gains `founder_activity`. For each fact and class it reports events by the founder, events on the founder's content, and events excluding the founder; the three add up to the class total. It also gives this week's North Star pairs as founder dependent and excluding the founder.
  * `app_founder_activation_measures` gains the class 1 share involving the founder's content, and the 7-day activation figure without it.
  * The founder is identified as the founder cohort in `ops.member_access`, the same test the North Star already uses for `founder_dependent`.
  * The North Star definition, the classes, and every rewards and settlement function are unchanged. There are no new public functions.
* **Viewed-state safeguard.**
  * The two exceptions of test 067 are confirmed. Both are revoked from public, anon, authenticated and service_role. Neither is used by any qualification, settlement, points or rewards function; test 092 pins the full list of callers.
  * `ops.creator_insights` returns counts only.
  * `analytics.activation_member_rows` reaches the founder only as aggregates.
  * One gap was found and fixed for staging: `app_creator_insights`, a creator's own insights, returned raw small counts. The app hid counts below its minimums, but a direct call did not, so a count of 1 could reveal that one particular follower viewed a post. `20270124100000_creator_insights_thresholds` applies the app's own minimums on the server. What members see in the app does not change.
  * The safeguard approval takes effect with this fix. Founder row 26 on staging: as a creator with fewer viewers than the minimum, `select public.app_creator_insights();` shows those counts hidden.

## 10. Final policy changes for the consolidated publication approval (F1)

The full before and after text is in [policy-drafts/CHANGES.md](policy-drafts/CHANGES.md). Versions: Terms 1.1-interim, Privacy Notice 1.3-interim, Rewards Rules 1.4-interim; Community Standards unchanged. Since the first drafts, only F1 and F10 have changed them:

| Where | Final wording added |
|---|---|
| Rewards, Read this first (3.2) | "They don't carry over automatically into any balance that can be redeemed at launch." |
| Rewards, section 11 (3.7) | "If early access or a pilot ends, simulated balances end too. Points and simulated earnings from early access or a pilot don't carry over automatically into any balance that can be redeemed at launch." (This replaces "and don't carry over unless new terms that you accept say so".) |
| Rewards, What changed (3.3) | The early access balances bullet now names the no carry over rule |
| Rewards, section 9 (3.6) | Sample creators "reach creator qualification only through the same creator goals as any creator, with no special treatment" (F10) |
| Terms, section 4 (1.4), and What changed (1.2) | "Points and simulated earnings from early access don't carry over automatically into any balance that can be redeemed." |

**At the sitting:**
* approve these texts;
* set the effective date;
* follow PUBLICATION-PLAN.md steps 1 and 2 (publication PR, then requirements);
* turn on `registration_funnel` (F6).

Not reviewed by legal counsel, as before.

## 11. Content format coverage (F2)

All 2,112 approved posts are text. The batch format and the loader carry text only, and nothing was invented. The 45-day plan assumed about one post in four would have an image.

| Need | Personas |
|---|---|
| Most need photos or video | Noor (art), Marcus (fitness form), Rosa (food), Camille (style) |
| Would benefit | Aiko, Kofi, Lin, Diego, Jules |
| Text is fine | The other 13 |

The founder chooses one of these before the start date:
* **(a) Launch text only.** Record it as a decision. Nothing else changes.
* **(b) Add media later.** Add a media path to the loader and queue (a small reviewed change). Commission original, rights-cleared images for the four personas first. Any new cost needs your approval.

Recommendation: **(a) for the start, (b) as a later improvement if engagement on those four lags.** Text posts are what the queue publishes safely today.

## 12. Evidence log

| Date | Check | Result |
|---|---|---|
| 2026-12-06 | Production state (F4) | Check #53: nothing pending, 4 held; 75 migrations through `20270118100000` |
| 2026-12-06 | Content checker and loader dry run (F2) | OK, highest similarity 0.147; all nine batches planned with three trial start dates |
| 2026-12-06 | RPC compatibility on the reconciled staging tree | 75 migrations through `20270118100000`; only the waitlist and SP-ACT-001 calls ahead, each with its fallback |
| 2026-12-07 | Hosted staging acceptance, automated (`staging-acceptance`, run 47741924706, desktop and mobile) | SQL acceptance and hosted browser rows 1, 2, 3, 5, 8, 9, 10, 12, 13, 19, 20, 21, 22, 26: pass |
| 2026-12-07 | Founder hosted staging acceptance with genuine registration and real email | Pass: invitation registration (row 1); confirmation email delivered and confirmed (row 3); interests and onboarding (row 9); app access; used confirmation link recovery (row 4); sign-in of an existing account; confirmation resend (row 3); referral registration with 10 pending points shown (row 22, points); password reset. Staging registration closed again and the Auth sign-up setting restored |
| 2026-12-07 | Founder finding, staging setup | The first registration failed because Supabase Auth sign-ups were disabled on staging; allowing them fixed it. Production check added to the owner session (step 9c) |
| 2026-12-07 | Founder finding, P2, non-blocking | The used confirmation link recovery page says "Press Continue" but shows no Continue button. Not fixed in this release |
| 2026-12-07 | Not tested by the founder as distinct journeys | Row 11 (registration from a shared post), row 7 (confirmed but unfinished registration) and row 6 (registering again with an existing address). Row 7 is covered by the local real-Auth browser suite (`e2e/auth-journey.e2e.cjs`); rows 6 and 11 only by unit tests with Auth mocked, so a local real-Auth browser check is being added. None of the three is marked passed on hosted staging |
| 2026-12-07 | Member Production before the release | Backup 10:00:18 UTC confirmed by the founder; identity marker present; required versions Terms 1.0, Privacy 1.2, Standards 1.0, Rewards 1.3 (an earlier read of Privacy 1.0 and Rewards 1.1 was superseded by the founder's identity-verified read); registration paused by the founder until the release; caps 103, 50, 25 unchanged |

## 13. Hosted browser rows brought up to the current app (Dec 23, 2026)

Run 51429675621 (suite `all`, staging `ba057a26`, visual_first on, photos open to members) was the first run of the
SP-ACT-001 hosted browser rows since the seed refusal fixed in #413 hid them. Rows 9 and 22 failed and row 19 skipped.
All three were the test, or staging's data, not the app. Each row checks what it checked on Dec 7 (run 47741924706);
only the way it reaches the screen changed. `e2e/hosted/sp-act-001.hosted.cjs` and the input step of
`.github/workflows/staging-acceptance.yml` were updated.

| Row | What the Dec 23 run saw | Cause | Superseded behaviour | What the row does now |
|---|---|---|---|---|
| 9 first run | `locator.waitFor: Timeout 20000ms` at both sizes (rows 10, 12, 13, 20 and 21 then skipped) | Stale test. Two screens changed after Dec 7. (1) With design_v2 on (Porcelain, on on staging), the interests step's heading reads "What do you want to see more of?", so the row waited for "What are you into?", which never came. (2) Founder directive B3 (synced to staging Dec 8) ends first run with an optional profile picture step right before Discover, and the row waited for Discover only | "What are you into?" as the only interests heading; Discover straight after the interests or what matters step | Accepts either interests heading (same step, same chips, still exactly two Skip for now); leaves the picture step for later with "I'll do this later" as a member would, then requires Discover at `/app/discover` with no tour and no welcome screens left over. Every assertion is unchanged. A failure now names the last step reached |
| 22 My Split referrals | `locator.click: Timeout 20000ms` | Stale test. The row opened only the classic page's "More about My Split" Referrals row. Staging shows My Split as Package A's tabs (my_split_tabs: Referrals under Earn) or SP-005's journey (split_journey: Referrals under "Invite friends"), so that row is not there | One My Split layout | Opens Referrals in whichever approved layout staging shows (classic row, Earn tab, Invite friends) and checks the same card: Acceptance Follower 1 among those who joined, and the places left today. The detail says which layout was used |
| 19 sample creator | Skip: "no active sample creator with a published post on staging" | Data state, not visual_first. The input step's query never filtered text posts, and visual_first hides nothing from it (it changes no `deleted_at` or `hidden_at`, and a post's own page is untouched). The seed reported that every subject already has an active real sample creator, yet none of them has a live post on staging | A creator was used only with a live post, so the whole row skipped without one | Picks an active sample creator, preferring one with a live photo or video post, then any live post, then none. The profile badge, the About sample creators link and Help are always checked; the post badge whenever a post exists. A read-only notice counts what staging's sample creators have, so the data state is visible in every run. No content is created |

### Rows 10, 12 and 13 (exposed by run 51445996140)

With row 9 passing, run 51445996140 ran rows 10, 12 and 13 for the first time since Dec 7. All three failed at both
sizes against screens that have since changed. Each cause was checked against staging's own runs before the change:
run 51444817263 (ux13 suite, same evening) read every SP-UX-002 v1.3 switch, `ux13_my_interests` included, as on in the
app; run 51445996140 showed first run answering "What brings you to Splitpost?" (row 9) and Create then showing the what
you share question, not the intent question (row 12).

| Row | What run 51445996140 saw | Cause | Superseded behaviour | What the row does now |
|---|---|---|---|---|
| 10 interests kept | `locator.click: Timeout 20000ms` | Stale test. With `ux13_my_interests` on, Settings › Discover is "Your Discover choices" and has neither the old interests list nor Make Splitpost yours, so the button the row clicked is not there | Interests listed in Settings › Discover, or reached from Make Splitpost yours › About you | While My Interests is on (as the app reads it: `/app/interests` stays on My Interests), requires both first-run picks among My Interests' selected interests. Otherwise exactly as before |
| 12 Create prompts | Intent question not shown | Stale test. Create asks "What brings you to Splitpost?" only of a member who has not answered it; with the 08 switches on, first run now asks it (row 9), so asking again on Create would be wrong | The intent question always expected on Create | When first run asked it: the intent question is not asked again, the what you share question is, posting is not blocked, and Not now keeps it away after a reload. When first run did not ask it: exactly as before |
| 13 Tune For you | No Tune For you on any of four Discover visits | Stale test. While `ux13_my_interests` is on, My Interests takes the place of Tune For you (`TuneDiscoverPrompt` is not part of the v1.3 Discover) | A Tune For you nudge from the third Discover visit, put off with Not now | While My Interests is on: Discover never nags (no Tune For you on four visits) and Settings › My Interests opens My Interests. Otherwise exactly as before |

Open question for the next run, not settled by code reading alone: first run saves interests with
`app_set_profile_details` (the legacy `social.member_topics`), while My Interests reads `social.member_interest_nodes`,
which is copied from the legacy list only when `ux13_my_interests` is switched on. If row 10 fails with 0/2 selected, a
member who joins after the switch went on does not see their first-run picks in My Interests: an app defect to fix
in the app, not in the test.
