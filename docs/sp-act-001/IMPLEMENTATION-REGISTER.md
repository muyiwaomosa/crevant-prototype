# SP-ACT-001 implementation register

Owner key: **Claude** builds, tests and merges under the standing authorization (docs/RELEASE-GOVERNANCE.md); **Founder** for reserved decisions and actions only. Day 0 is 2026-12-06. Status is updated in the same PR as the work.

Release path: feature branch, then PR into `staging` (Claude merges when CI is green), then the founder's staging database apply and acceptance, then a founder-approved PR from `staging` work to `main` (merging app code to `main` deploys member Production) and the founder's member Production database apply.

## Release 1: member acquisition (target day 2 on staging)

| ID | Item | Owner | Depends on | Acceptance | Status |
|---|---|---|---|---|---|
| R1.1 | One-screen registration: display name, show password, no confirm password, separate 18+ and policy checkboxes | Claude | | Unit tests; browser journey on local Supabase registers and confirms | On staging (#227) |
| R1.2 | Check email screen: resend with 60 s cooldown, change email, sign in | Claude | | Real Auth resend in the browser journey; cooldown enforced | On staging (#227) |
| R1.3 | Expired or used link: send a new link in place, invite and details kept | Claude | R1.2 | Browser journey with an expired link recovers without restarting | On staging (#227) |
| R1.4 | Accurate sign-in feedback for an unconfirmed email, with resend | Claude | R1.2 | Browser journey signs in unconfirmed and gets the right message | On staging (#227) |
| R1.5 | Existing account path: the email helps the owner sign in; the screen reveals nothing | Claude | R1.2 | Same screen for new and existing addresses; existing address receives a sign-in email | On staging (#227) |
| R1.6 | Interrupted registration recovery ("finish joining": link, 18+, current policies) | Claude | | Account without membership can finish joining; acceptance recorded at the time given; attribution kept | On staging (#229) |
| R1.7 | Early capacity check when the link opens and on submit | Claude | | Full, paused and referrer limit shown before the password; claim still re-checks | On staging (#229) |
| R1.8 | Registration funnel events, no personal data, 90-day retention then aggregate, founder-only access | Claude | | Database tests for RLS and retention; events visible in a founder view | On staging (#229) |
| R1.9 | Permanent policy safeguard: offer whichever version is required; CI and runtime checks | Claude | | Deploy before or after the requirement both work in tests | On staging (#230) |
| R1.10 | Progressive onboarding: no welcome cards or tour on first run, optional interests, land on Discover; intent, expertise and consents asked in context | Claude | R1.1 | Compat sweep and onboarding journey pass; new member reaches Discover in 4 steps | On staging (#232) |
| R1.F1 | Hosted Auth email rate limits and Resend limits confirmed against the 60 s cooldown | Founder | | Values recorded | Open |
| R1.F2 | Staging database apply and acceptance of Release 1; then Production approval | Founder | R1.1 to R1.10 | Recorded runs | Open; ready to run (STAGING-APPLY.md) |

## Release 2: content and member activation (target day 4 on staging)

| ID | Item | Owner | Depends on | Acceptance | Status |
|---|---|---|---|---|---|
| R2.1 | Official account set up on member Production (existing audited script) | Founder | | `social.official_account` present; welcome post live | Open |
| R2.2 | Managed account registry, `sample` class, guards (no referral, no engagement by sample accounts, never counted as a genuine member, outside registration capacity) | Claude | | Database tests | On staging (#231) |
| R2.3 | Audited sample creator provisioning (owner only, verified Splitpost mailbox, sign-in disabled, operator acceptance record) | Claude | R2.2 | Database tests; provisioning script dry run on local | On staging (#231) |
| R2.4 | Publishing queue and pg_cron worker: approved rows only, idempotent, retries, pause and resume, cancel and replace, logs, buffer alert | Claude | R2.2 | Database acceptance script in CI (publish, retry, duplicate refusal, pause, cancel) | On staging (#231) |
| R2.5 | Badge and disclosure on posts, cards and profiles; About sample creators page | Claude | R2.2 | Browser journey; compat sweep with and without the migration | On staging (#235) |
| R2.6 | Persona matrix, schedule profiles, 45-day editorial plans, initial content samples for founder review | Claude, then Founder review | | Founder approves personas and samples (D10) | Drafted for founder review (#228) |
| R2.7 | Initial 132 posts and first 14 days (616) drafted, checked and reviewed; rolling 7-day batches after | Claude drafts, Founder approves | R2.6 | Loader accepts the batches; duplicate and claim checks pass | All 2,112 drafted, checked and awaiting founder approval (#228, #236, #239, #241) |
| R2.8 | Contextual education: first follow sheet, first points moment, simple Home return line | Claude | | Browser journey | On staging (#238) |
| R2.9 | Improved referral visibility (who joined through my link, places left today) | Claude | | Browser journey | On staging (#238) |
| R2.10 | Policy drafts (Terms, Privacy Notice, Rewards Rules) for approval | Claude drafts, Founder approves | | Founder approval; published under rule 6 | Drafted for founder approval (#226) |
| R2.F1 | Hosted actions: sample account addresses (recommended: plus-addressed aliases of one Splitpost mailbox, Auto confirm; no individual mailboxes), pg_cron job install, provisioning runs, simulation start date | Founder | R2.2 to R2.4 | Recorded runs | Open; steps in FOUNDER-REVIEW-PACKAGE.md section 3 |

## Release 3: economic and business validation (target day 6 on staging)

| ID | Item | Owner | Depends on | Acceptance | Status |
|---|---|---|---|---|---|
| R3.1 | Sample creators accrue simulated creator earnings through the existing engine (D5) | Claude | R2.2 | Database tests; no parameter changed | On staging (#240) |
| R3.2 | Controlled synthetic fan rewards and settlement tests, isolated from genuine members' settlements and traction metrics | Claude | R2.2 | Acceptance script proves genuine settlement lines unchanged with and without synthetic activity | On staging (#240) |
| R3.3 | Three reporting classes across founder metrics and creator insights | Claude | R2.2 | Database tests; class 3 proven isolated | On staging (#240) |
| R3.4 | Activation funnel and retention views (SQL views, not dashboards) | Claude | R1.8 | Views return the section 11 measures on a seeded local database | On staging (#240) |
| R3.5 | Integrated acceptance of all three releases against a real backend | Claude, then Founder on hosted staging | All | Evidence recorded per RELEASE-GOVERNANCE | Next: after the staging apply (STAGING-APPLY.md) |

## Dependencies and blockers

* Founder review package (policy changes, personas and samples, schedule and setup, decisions and blockers): [FOUNDER-REVIEW-PACKAGE.md](FOUNDER-REVIEW-PACKAGE.md). Staging apply and acceptance for Release 1 and the R2 database: [STAGING-APPLY.md](STAGING-APPLY.md).

* No genuine blocker for building. Hosted applies, Production deployment, policy publication and the simulation start wait on the founder, as reserved.
* `pg_cron` is already used on the hosted projects; the new job uses the same audited install pattern.
* The registration count verification for D2 is still pending.

## Founder request of December 7, 2026: automatic referral confirmation

| ID | Item | Owner | Depends on | Acceptance | Status |
|---|---|---|---|---|---|
| RA.1 | Legitimate qualified referrals confirmed automatically through the founder's own decision (system actor), concerns kept for the founder with reasons, idempotent owner-only reconciliation; D1: the founder's referrals confirm like anyone's, a founder-related referral kept for review is approved only through the owner-only `ops.approve_founder_referral` with a written justification; switch `referral_auto_confirm` created off (20270124300000, held from member Production) | Claude | R2.2 | Database tests (supabase/tests-local/780, supabase/tests/095, the two-session race test), staging acceptance `scripts/db/staging-acceptance/referral-auto-confirm.sql`, rollback and its test | Built on `claude/referral-auto-confirm` |
| RA.2 | Founder Insights: the referral review recommendation links to the referral review page | Claude | | Unit test in src/app/app.test.tsx | Built on `claude/referral-auto-confirm` |
| RA.F1 | Rewards Rules wording for automatic confirmation ([draft](policy-drafts/REFERRAL-AUTO-CONFIRMATION.md)); staging apply; switch on and the one-shot reconciliation (`select ops.reconcile_referral_auto_confirm('founder', '<reason>');`); member Production release | Founder | RA.1 | Recorded runs; Rules published and required under rule 6 before or with the switch | Open |
