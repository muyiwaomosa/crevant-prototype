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
| R1.F1 | Hosted Auth email rate limits and Resend limits confirmed against the 60 s cooldown | Founder | | Values recorded | Open: exact settings to read in ACCEPTANCE-PACKAGE.md section 7 (F7) |
| R1.F2 | Staging database apply and acceptance of Release 1; then Production approval | Founder | R1.1 to R1.10 | Recorded runs | Open; ready to run (STAGING-APPLY.md) |

## Release 2: content and member activation (target day 4 on staging)

| ID | Item | Owner | Depends on | Acceptance | Status |
|---|---|---|---|---|---|
| R2.1 | Official account set up on member Production (existing audited script) | Founder | | `social.official_account` present; welcome post live | Open: existing audited procedure confirmed (F9); after the Production release |
| R2.2 | Managed account registry, `sample` class, guards (no referral, no engagement by sample accounts, never counted as a genuine member, outside registration capacity) | Claude | | Database tests | On staging (#231) |
| R2.3 | Audited sample creator provisioning (owner only, verified Splitpost mailbox, sign-in disabled, operator acceptance record) | Claude | R2.2 | Database tests; provisioning script dry run on local | On staging (#231) |
| R2.4 | Publishing queue and pg_cron worker: approved rows only, idempotent, retries, pause and resume, cancel and replace, logs, buffer alert | Claude | R2.2 | Database acceptance script in CI (publish, retry, duplicate refusal, pause, cancel) | On staging (#231) |
| R2.5 | Badge and disclosure on posts, cards and profiles; About sample creators page | Claude | R2.2 | Browser journey; compat sweep with and without the migration | On staging (#235) |
| R2.6 | Persona matrix, schedule profiles, 45-day editorial plans, initial content samples for founder review | Claude, then Founder review | | Founder approves personas and samples (D10) | Approved: 22 personas and the Arjun Bhatt rename (F2) |
| R2.7 | Initial 132 posts and first 14 days (616) drafted, checked and reviewed; rolling 7-day batches after | Claude drafts, Founder approves | R2.6 | Loader accepts the batches; duplicate and claim checks pass | Approved under founder delegation (F2, #243): 19 posts corrected, evidence in content/REVIEW.md; text only, media choice in ACCEPTANCE-PACKAGE.md section 11; start date open (F5) |
| R2.8 | Contextual education: first follow sheet, first points moment, simple Home return line | Claude | | Browser journey | On staging (#238) |
| R2.9 | Improved referral visibility (who joined through my link, places left today) | Claude | | Browser journey | On staging (#238) |
| R2.10 | Policy drafts (Terms, Privacy Notice, Rewards Rules) for approval | Claude drafts, Founder approves | | Founder approval; published under rule 6 | Approved in principle (F1); no carry over rule added; final texts for the publication sitting (ACCEPTANCE-PACKAGE.md section 10) |
| R2.F1 | Hosted actions: sample account addresses (recommended: plus-addressed aliases of one Splitpost mailbox, Auto confirm; no individual mailboxes), pg_cron job install, provisioning runs, simulation start date | Founder | R2.2 to R2.4 | Recorded runs | Open: one mailbox, plus-addressed aliases, Auto confirm approved (F3); verify alias delivery first (ACCEPTANCE-PACKAGE.md section 6) |

## Release 3: economic and business validation (target day 6 on staging)

| ID | Item | Owner | Depends on | Acceptance | Status |
|---|---|---|---|---|---|
| R3.1 | Sample creators accrue simulated creator earnings through the existing engine (D5) | Claude | R2.2 | Database tests; no parameter changed | On staging (#240) |
| R3.2 | Controlled synthetic fan rewards and settlement tests, isolated from genuine members' settlements and traction metrics | Claude | R2.2 | Acceptance script proves genuine settlement lines unchanged with and without synthetic activity | On staging (#240) |
| R3.3 | Three reporting classes across founder metrics and creator insights | Claude | R2.2 | Database tests; class 3 proven isolated | On staging (#240) |
| R3.4 | Activation funnel and retention views (SQL views, not dashboards) | Claude | R1.8 | Views return the section 11 measures on a seeded local database | On staging (#240) |
| R3.5 | Integrated acceptance of all three releases against a real backend | Claude, then Founder on hosted staging | All | Evidence recorded per RELEASE-GOVERNANCE | Next: consolidated package ready (ACCEPTANCE-PACKAGE.md); Claude runs group A, founder runs the staging apply and group B |
| R3.6 | F13: founder activity separately identifiable in both founder reports (`20270124000000`) | Claude | R3.3 | Database tests 092 and 750; rollback test | Built; into staging with the staging reconciliation |
| R3.7 | Viewed-state safeguard: confirm the two exceptions; server-side insights minimums (`20270124100000`) | Claude | R3.3 | Database test 093; rollback test; app behaviour unchanged | Built; approval takes effect with it |
| R3.8 | F4: staging carries member Production's SP-UX-003 release record (held list, allowlist, `appliedThrough`) | Claude | | Release list guards pass | Into staging (ACCEPTANCE-PACKAGE.md section 4) |

## Dependencies and blockers

* Founder review package (policy changes, personas and samples, schedule and setup, decisions and blockers): [FOUNDER-REVIEW-PACKAGE.md](FOUNDER-REVIEW-PACKAGE.md). Staging apply and acceptance for Release 1 and the R2 database: [STAGING-APPLY.md](STAGING-APPLY.md).

* No genuine blocker for building. Hosted applies, Production deployment, policy publication and the simulation start wait on the founder, as reserved.
* `pg_cron` is already used on the hosted projects; the new job uses the same audited install pattern.
* The registration count verification for D2 is still pending: the query is ready (F8, ACCEPTANCE-PACKAGE.md section 8).
* Decisions of December 6 (F1 to F13): [DECISIONS.md](DECISIONS.md). The consolidated path to member Production: [ACCEPTANCE-PACKAGE.md](ACCEPTANCE-PACKAGE.md).

## Founder request of December 7, 2026: automatic referral confirmation

| ID | Item | Owner | Depends on | Acceptance | Status |
|---|---|---|---|---|---|
| RA.1 | Legitimate qualified referrals confirmed automatically through the founder's own decision (system actor), concerns kept for the founder with reasons, idempotent owner-only reconciliation; D1: the founder's referrals confirm like anyone's, a founder-related referral kept for review is approved only through the owner-only `ops.approve_founder_referral` with a written justification; switch `referral_auto_confirm` created off (20270124300000, held from member Production) | Claude | R2.2 | Database tests (supabase/tests-local/780, supabase/tests/095, the two-session race test), staging acceptance `scripts/db/staging-acceptance/referral-auto-confirm.sql`, rollback and its test | Built on `claude/referral-auto-confirm` |
| RA.2 | Founder Insights: the referral review recommendation links to the referral review page | Claude | | Unit test in src/app/app.test.tsx | Built on `claude/referral-auto-confirm` |
| RA.F1 | Rewards Rules wording for automatic confirmation ([draft](policy-drafts/REFERRAL-AUTO-CONFIRMATION.md)); staging apply; switch on and the one-shot reconciliation (`select ops.reconcile_referral_auto_confirm('founder', '<reason>');`); member Production release | Founder | RA.1 | Recorded runs; Rules published and required under rule 6 before or with the switch | Open |

## Founder authorization of December 8, 2026: four execution gates

Supabase Pro retained; 2 GB photo cap with a 256 MB member reserve, egress review at 100 GB and pause at 200 GB; US$15 Gemini test budget as the maximum; no other expenditure. Sample publishing and registration stay paused.

| Gate | Scope | Status |
|---|---|---|
| G1 | Genuine member publishing readiness and member Production verification | **Accepted by the founder, Dec 8, 2026** (evidence below) |
| G2 | Representative image generation, quality and cost review (`scripts/media/sample-media-generate.mjs`: every request sent, retries and failures included, counted at a full image plus a prompt allowance within the US$15) | **Paid run made, Dec 8, 2026**: 16 of the 18 from the Gemini API (US$0.97 counted of the US$5.60 cap), Rosa's two from ChatGPT; waiting on the founder's contact sheet review (see below) |
| G3 | Staging deployment and end-to-end verification (`claude/sample-media-staging`: migration 20270125000000, post-media sample route, upload workflows; staging DB suite 1,246 checks and the guard files pass) | Prepared; PR after G2 review |
| G4 | Member Production release and opening experience acceptance | Reserved to the founder |

**G1 evidence (founder, member Production, Dec 8, 2026).** Readiness query `docs/sp-act-001/media/02-member-publishing-readiness.sql` run before and after the change.

* 7 active members, 6 of them not the founder; photo publishing open to all members (`photos_audience = members`).
* Six hosted processing checks passed: 546, 638, 572, 552, 548 and 546 ms.
* `ops.set_media_settings('founder', true, 2147483648, 100, 200)`: photo cap 1 GB to 2 GB, egress review 100 GB, pause 200 GB; photo storage used 1.6 MB.
* A member who is not the founder published, viewed and deleted a text post, a photo post and a video post in the app, video playback included.
* Equivalence of existing and newly registered members (text, photo and video start, delete) verified on a copy of the schema with the same switches.
* Cost: spend cap on. Invoice of Dec 18, 2026 projected at US$48.21 before tax (US$36.11 incurred, US$12.10 to come), US$6.27 tax, US$54.48 in total. The spend cap does not cover compute; four projects are billed compute (see docs/INFRASTRUCTURE.md for `splitpost-members-rehearsal-v2`).

**G2 attempt (Dec 8, 2026).** The key is held only by the environment's network proxy (`x-goog-api-key`, no prefix); the generator sends a placeholder the proxy replaces, runs with `NODE_USE_ENV_PROXY=1`, and never prints or records the key. Authentication passed on the free model list (`--check`: `models/gemini-3.1-flash-lite-image`, Nano Banana 2 Lite, `generateContent`). The first image request, `avatar-rosacooks`, was refused with HTTP 429 `RESOURCE_EXHAUSTED`, and Google's details name only free tier quotas (`GenerateRequestsPerDayPerProjectPerModel-FreeTier`, `GenerateRequestsPerMinutePerProjectPerModel-FreeTier`, `GenerateContentInputTokensPerModelPerMinute-FreeTier`): the key's project has no billing account linked, so it is not on the paid tier the authorization requires. No image was made. Four requests were sent (three before the generator learned not to retry a quota refusal, one diagnostic); the ledger counts them at US$0.14 under its rule, though Google bills nothing for a refused request. G2 resumes once billing is enabled on the key's Google Cloud project (AI Studio, the key's project, Set up billing) or a key from a paid-tier project replaces the network secret. Generator change: Google's documented `generateContent` method (the model does not list the interactions method), any text or thinking tokens added at the image rate, a US$0.01 reserve per possible request, and no retry after a quota or billing refusal.

**G2 approach change (founder, Dec 8, 2026).** Images are generated by the founder in ChatGPT with the existing ChatGPT Plus subscription. Paid Gemini billing is not enabled and nothing else is bought; the Gemini generator stays in the repository unused, and its ledger stays at the four refused requests. Claude keeps the image requirements, the processing, the validation, the attribution and the publishing; the sample media pipeline (`sample-media-prepare.mts`, contact sheet review, `sample-media-upload.mjs`, the owner's `apply.sql`) is unchanged, and so are the safeguards: nothing is uploaded before the founder approves the contact sheet, and nothing appears before the owner runs the batch's apply step.

* **Manifest:** `docs/sp-act-001/media/opening-manifest.json` and `.csv`, 136 images (22 profile pictures, 22 covers, the 92 opening photo posts of the format plan), each with an identifier (`CRV-IMG-001` to `-136`), batch, creator and persona, destination, post, size, expected file name, prompt, alt text and generator. Written by `scripts/media/image-brief.mjs` from the batch specs; `--check` fails unless the specs cover the plan exactly once.
* **Batches:** `media-test-1` (the approved 18, `test-batch.json`), then `media-opening-2` to `-5` (`docs/sp-act-001/media/opening/`). food-s05 and fitness-s05 are photo posts in the format plan but were not among the 18; they are in `media-opening-2` as photos only (`"identity": false`, the one change to `sample-media-prepare.mts`).
* **Briefs:** `docs/sp-act-001/media/briefs/<batch>.md`, ready-to-paste ChatGPT prompts with the expected file names and the consistency rules.
* **Intake:** `node scripts/media/image-brief.mjs --status <folder> --batch <batch> --record` checks every expected file (present, named, readable, large enough, right shape, no duplicates, no stray downloads) and records the originals' provenance (sha256, size, format, OpenAI content credential present) in `docs/sp-act-001/media/provenance/`, since preparation re-encodes the images and drops their metadata.
* **Founder decisions before generation (Dec 8, 2026):** profile pictures photorealistic, of fictional, visually distinct people (PERSONAS.md updated; the "Sample creator, run by Splitpost" badge and profile disclosure unchanged); natural social media photography; approved avatars used as the reference wherever the creator appears; processing left to the existing pipeline; US$0 additional spend; publishing paused until approval. The founder checks every image (prompt and post match, visual identity, no text or branding, natural faces and hands, no children's faces, aspect ratio, exact file name) and finishes the 18 of `media-test-1` before the other 118.
* **Batch 2 added:** `media-opening-2` (Noor, Camille, Aiko, Jules, plus food-s05 and fitness-s05 as photos only) is CRV-IMG-107 to 136, so the identifiers already released (001 to 106) are unchanged. Intake and preparation dry-run with stand-in images: 30 of 30 accepted; the two photos-only entries reach `apply.sql` as photos of rosacooks and marcusmoves.

**G2 back to the Gemini API (founder, Dec 8, 2026): CA$8 prepaid credit, auto-reload off.** The generator reads the finalized manifest (`--manifest opening-manifest.json --batch <batch>`: the manifest prompt verbatim without its ChatGPT size sentence; 1:1 pictures, 21:9 covers, the only 1K shape at least 1500 px wide, and 3:2 photos), sends the creator's approved profile picture with every prompt that shows the creator, and takes `--budget` to lower the cap below US$15 (set to US$5.60: CA$8 at a deliberately low 0.70, the US$0.14 already counted included). The free authentication check passed; the one paid test request (food-s01) was refused again with HTTP 429 naming only free tier quotas, so the key's project is still not on paid billing. No image was made; the ledger counts US$0.175 in all (five refused requests), Google bills nothing. Stopped: generation resumes only when the key's project shows a paid tier in AI Studio. Rosa's profile picture and cover from ChatGPT stay as CRV-IMG-001 and 002.

**G2 paid test, second attempt (Dec 8, 2026).** The founder reported the key ending D5CQ on Tier 1 (Default Gemini Project, linked to the billing account) and authorized a bounded run: one test, then the other 15 within the US$5.60 cap. The test request (food-s01) was again refused with HTTP 429 naming only free tier quotas; per the instruction, stopped without retrying and the 15 were not started. No image was made; the ledger counts six refused requests, US$0.21, and Google bills nothing. The environment holds one network secret for the Gemini host (`x-goog-api-key`); its value cannot be read here, so whether it is the D5CQ key is for the founder to confirm.

**G2 paid run, third attempt (Dec 8, 2026): paid tier confirmed, 16 images made.** The network secret now holds the D5CQ key (Tier 1). Free authentication check passed; the founder approved one bounded run: food-s01 as the test, then the other 15 of `media-test-1` only if it returned an image, within the US$5.60 cap (US$0.21 already counted). The test returned an image, and all 16 were made at the first attempt, with no refusal, retry or failure (`serviceTier: standard`). Rosa's profile picture and cover stay as the ChatGPT originals (CRV-IMG-001, 002) and were not requested. Ledger: 22 requests, US$0.97 in all (US$0.76 for the 16 images, about US$0.047 each with 440 extra output tokens counted at the image rate; US$0.21 for the six earlier refusals, which Google does not bill); US$4.63 of the cap unused. Sizes as designed: pictures 1024 x 1024, covers 1584 x 672, photos 1264 x 848.

Quality review before the founder's contact sheet approval (originals only; nothing prepared, uploaded or applied):

* **Accepted (14):** food-s01, -s02, -s03, -s06; Marcus's picture, cover and fitness-s02, -s03, -s04, -s06 (the same face in all three images that show him, from the reference); Daniel's picture and cover; faith-s02, -s04. Natural light and settings, no text, labels or branding, natural hands. Minor: food-s01 has a small handwritten list and photos on the fridge, unreadable at post size.
* **Founder decision (1):** faith-s05 shows both faces in full, where the prompt asks for faces mostly turned away; otherwise natural and on brief.
* **Rejected (1):** faith-s06 shows a young child, and the model blacked out two faces with dark patches, while the older woman's face is shown; it fails the no children's faces rule and the faces-not-shown brief. A regeneration needs a rewritten prompt (adults only, hands and table) and a new approval; it was not resent.

Waiting on: the founder's contact sheet approval and decisions on faith-s05 and faith-s06, and Rosa's two ChatGPT originals for preparation. Publishing and registration stay paused.

**G2 corrections (founder, Dec 8, 2026).** The founder validated the automated approach and authorized two regenerations within the US$5.60 cap, then a third (food-s01) on review.

* **Originals preserved:** the GitHub repository is public, so the originals are not committed. They are held in a private, owner-only Claude artifact, "media-test-1 originals" (slug `00a517d2-73ae-486e-9b7a-f92a0756414d`): the 16 accepted or regenerated originals under `originals/`, the three rejected first versions under `rejected/`, and `SHA256SUMS.txt`; the stored sha256 of every file matches the generator's output.
* **Prompts revised in `test-batch.json`** (manifest, CSV and brief rebuilt with `image-brief.mjs`, `--check` passes; no code change): faith-s05 seen from behind, neither face visible; faith-s06 adults only, hands, forearms, bread and table, no faces or children; food-s01 bare fridge door, unlabelled jars, nothing written.
* **Regenerated, one request each, first attempt:** faith-s05, faith-s06 and food-s01; all three pass review (food-s01 v1 failed the no-text standard: handwritten list, calendar numerals and a labelled magnet on the fridge). 13 originals provisionally accepted, 3 regenerated for final approval.
* **Ledger:** 25 requests, 19 images, US$1.12 of the US$5.60 cap (US$0.91 for images, mean US$0.048 each; US$0.21 for six refusals Google does not bill).
* **Rosa's two ChatGPT originals:** the ZIP did not reach the session; CRV-IMG-001 and 002 remain placeholders on the contact sheet.
* **Projection for the 118 remaining images (batches 2 to 5), at the observed rate of 19 requests per 16 accepted images:** ledger US$5.62 (first pass) to US$6.68, bringing the ledger to US$6.74 to US$7.79, above the US$5.60 cap; about 94 more images fit under the cap. Estimated actual Google charges: US$0.67 to US$0.91 so far and US$5.57 to US$7.58 for the whole inventory, the low end if the 300 to 500 extra output tokens per image are billed far below the image rate, the high end if at it. The Google billing page for Dec 8 settles which. Not started; needs a founder decision.

**G2 direction (founder, Dec 8, 2026).** The remaining 118 images continue with automated Gemini generation (no return to ChatGPT, no quality reduction for cost); originals stay out of the public repository and in the private artifact. Execution plan for approval: [media/GATE-2-EXECUTION-PLAN.md](media/GATE-2-EXECUTION-PLAN.md): one bounded authorization (recommended cumulative ledger cap US$8.75; expected US$7.80 ledger, US$5.57 to US$7.58 estimated actual), batch by batch with the existing generator, review and regeneration in the session, stop rules unchanged. Rosa's two ChatGPT originals had still not reached the session (not attached, not found in mail); the media-test-1 contact sheet keeps their two placeholders until they arrive.

**G2 simplification (founder, Dec 8, 2026): all images from Gemini, cap US$8.75.** Rosa's ChatGPT originals are abandoned; CRV-IMG-001 and 002 were generated from the approved manifest. The cover passed; the first profile picture failed the no-text standard (cookbook spines with lettering, labelled spice jars), its prompt was revised in `test-batch.json` (plain bowls, unlabelled jars, no books, nothing written) and the second version passed. The media-test-1 representative set is complete: 18 images, 14 passed at the first version, 4 regenerated and passed, all stored with their rejected first versions and checksums in the private artifact (checksums verified). Attribution: the manifest's `generator` now names Gemini 3.1 Flash Lite Image (paid API) for all 136 images (the one-line constant in `image-brief.mjs`; manifest, CSV and briefs rebuilt, `--check` passes). Fictional creator disclosures unchanged. Ledger: 28 requests, 22 images, US$1.26 of the adopted cumulative cap of US$8.75. Plan updated with the observed 1.22 requests per accepted image: expected cumulative US$8.14 ledger, US$5.82 to US$7.93 estimated actual; remaining run needs at least US$6.88 of available credit. Waiting on: founder approval of the representative contact sheet and confirmation of sufficient prepaid credit; then the 118 run under one bounded authorization.
