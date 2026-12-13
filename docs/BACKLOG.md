# Development backlog

The order the founder has set for the pilot builds, and smaller items
recorded so they aren't lost. A build starts only after its plan is
approved.

## Builds

| Build | Status | Scope |
|---|---|---|
| 5.1 Richer profiles and interests | on staging | identity, interests, bio, follow reason, Discover by interest |
| 5.2a Reporting and moderation | on staging | reports, founder moderation, audit trail, 90-day retention |
| 5.2b Profile pictures and profile experience | on staging | private avatars with server-side decode and re-encode, crop and zoom, avatars everywhere; Clique confirmation fix; consistent follow and Clique feedback |
| 5.2c User feedback and feature requests | on staging | Send feedback (header on phones, sidebar on larger screens), three categories, safe feature context, founder-only inbox with status and private notes; required before external pilot invitations (`docs/FEEDBACK.md`) |
| 5.3 Photo publishing | **in review** (off until its staging gates pass) | one photo per post (1600 px plus an 800 px feed copy, re-encoded on the server), optional caption and description, server-controlled deletion queue with a schedule, evidence held for reports, founder switch, cap and processing-check gate (`docs/PHOTOS.md`) |
| 5.4 Video publishing | after 5.3, after its device investigation | one video per post on Supabase Storage, direct authorised uploads, quotas and monitoring; HEVC and captions decisions open (`docs/MEDIA_PLAN.md`) |
| Splitpost Flip | future discovery feature | both app-level and post-level insights; details to be defined. Not part of 5.2b |

5.2c, 5.3 and 5.4 are one sprint with separate PRs, migrations, staging
deployments and acceptance gates.

## Smaller items (not scheduled)

| Item | Found in | Notes |
|---|---|---|
| Serve the required policy version | SP-UX-003 incident, Dec 5, 2026 | The app offers only the policy versions it publishes, so between a deploy with new texts and `ops.set_policy_requirements` members owing an acceptance are stuck and sign-ups are refused (`docs/sp-ux-003/PRODUCTION-ACCEPTANCE.md`, section 4). Keep the previous texts (already in `docs/policies/interim-1.0/archive/`) and offer whichever version `app_my_policy_status` reports as required, at sign-in and at registration, so deploy and requirement can happen in either order. Until then, `docs/RELEASE-GOVERNANCE.md` rule 6 applies |
| Scheduled 90-day report purge (pg_cron) | 5.2a | proposal in `docs/MODERATION.md`; needs the extension enabled |
| Report comments | 5.2a | only posts and profiles can be reported today |
| Tell authors when a moderator hides their post | 5.2a | the founder contacts them by hand for now |
| Staging rollback workflows for 5.1 and 5.2a | 5.1, 5.2a | scripts and tests exist; no workflow runs them on staging |
| Preview access for testers (Vercel Authentication) | tester grants | founder decision: shareable link, team access or password protection |
| Move the Preview to a long-lived branch | Build 4 | replaces `claude/pilot-membership-integration` |
| Close superseded PRs #76 and #77 | Build 4 | unmerged by design |
| Clean up storage objects of deleted accounts | 5.2b | done in 5.2b: the moderator's monthly "Picture storage" cleanup removes them |
| Scheduled picture-storage cleanup | 5.2b | today a monthly moderator task; could join the pg_cron proposal |
| Confirm hosted CDN behaviour for deleted pictures | 5.2b | unverified: how long a deleted file may still be served from cache on hosted staging |
| HEIC photos on Android Chrome | 5.2b | may not open; the editor asks for another photo |
| Undo after unfollow or removing from the Clique | 5.2b audit | approved for the backlog, not 5.2b |
| Picture links: refetch when an image fails, and on returning to the tab | 5.2b acceptance | not a blocker; post photos got this in 5.3, avatars were deliberately left unchanged; a changed picture can show initials in other open sessions for up to 50 minutes until a reload |
| Feedback retention closeout | 5.2c | the founder runs the closeout checklist within 30 days of the pilot evaluation formally closing (`docs/FEEDBACK.md`) |
| Publish the pilot privacy notice feedback wording | 5.2c | approved wording in `docs/PRIVACY-NOTICE-PILOT-FEEDBACK-DRAFT.md`; its own reviewed PR and notice version; **required before external invitations** |
| Publish the photo privacy wording | 5.3 | draft in `docs/PRIVACY-NOTICE-PILOT-PHOTOS-DRAFT.md`, with notes for review; publish with the feedback wording **before external invitations** |
| A workflow to run the photo cleanup schedule script | 5.3 | today the founder runs it once with psql (`docs/PHOTOS.md`); a manual staging workflow could replace that |
| Photo full copy at 1280 px | 5.3 | only if the hosted processing check fails at 1600 px |
| Recover an incomplete registration | Production onboarding, Dec 5 2026 | a signed-in account with no membership and no sign-up record (no link code, 18+ confirmation or policy acceptance) can't finish joining today; the founder deletes it and the person registers again. Members should recover on their own: a "finish joining" step that asks for the link, the 18+ confirmation and the current policies, records acceptance at the time it is given (not the account's creation time), and keeps referral attribution and every registration check. Accounts created in the Supabase dashboard skip the account creation hook, so onboarding goes only through invitation and referral links |

## After SP-UX-003 (founder, Dec 5, 2026; not in this release)

| Item | Area | Notes |
|---|---|---|
| Historical reach trends | Intelligence | People reached over time in Insights. Needs reach recorded per week; today only period totals exist, so nothing is drawn rather than invented |
| Weekly audience growth chart | Intelligence | Followers gained per week, on the Audience view. Same per-week data need |
| Trending content discovery | Discover | Posts gaining authentic engagement momentum (recent saves, meaningful comments, reposts from distinct members), not popularity or follower counts alone; same eligibility and safety rules as For you |
| New creators discovery | Discover | Fair exposure for emerging creators, shown in the approved People grid |

## Technical improvements (founder, Dec 7, 2026; assess before recommending)

| Item | Area | Notes |
|---|---|---|
| GitHub merge queue feasibility | Delivery | Every merge into `main` makes other open PRs fall behind; the classic protection rule's "Require branches to be up to date before merging" then reruns their full CI (20 to 25 minutes) before they can merge. Branch protection stays as it is (founder, Dec 7). Assess, before recommending: availability for this repository's plan and visibility, cost (Actions minutes for queue runs), configuration (workflows need a `merge_group` trigger; the required checks must report on queue runs; the ruleset and the classic rule must agree), and compatibility with the Production protections: merging to `main` deploys `app.splitpost.ca` through Vercel, so the queue must test the exact merged result before it lands and keep pre-merge verification, with no post-merge detection in its place |
| CI optimization without weakening verification | Delivery | Measured Dec 7: the member Production verify job grew from 17 to 26 minutes (limit raised to 45, #267), the browser journey takes 18 to 25 minutes (limit 35). Options to assess: caching the local Supabase images and npm, splitting the browser journey across parallel runners, and skipping jobs a change cannot affect only where the skipped job still reports a required result. No required check removed and no test skipped |
| Sample content after January 25, 2027 (known gap KG-1) | Pilot launch, Dec 11 2026 | The pilot runs to February 9, 2027; the sample creators' scheduled posts end on January 25 (simulation day 45). Recorded only: no additional sample content or expenditure is authorized (founder, Dec 11). Revisit with week-one evidence (`docs/sp-act-001/PILOT-LAUNCH-RECORD.md`) |
| CI duration: four approved optimizations (founder, Dec 10, 2026; post-launch, not before the pilot opens) | Delivery | Approved in principle after the v1.3 release run restarted on a late failure: the member Production sequence is the last step of the Database job, so it reported about 40 minutes in. Target: CI of 20 to 25 minutes with no safeguard weakened and no added infrastructure cost (standard runners only). 1. **Parallelize the Production validation sequence**: run the member Production end to end sequence as its own job beside the Database job, still required. 2. **Cancel superseded PR validation runs**: a `concurrency` group per PR with cancel in progress for `pull_request` runs only; never on `push` to `main`, the deploy workflows or any run holding an environment approval. 3. **Safe change-based job selection**: skip a job only where the change cannot affect it, and the skipped job still reports its required result; no required check removed, no test skipped where its files changed. 4. **Cache the Supabase CLI and Node dependencies** (and the local Supabase images where the standard cache allows). Delivered as one small PR with its own CI, after registration opens. Release lessons (founder, Dec 11, 2026, after two further v1.3 CI cycles; required for every release from now on): 1. review the entire failed CI log before implementing any correction; 2. identify every independent failure, never assuming later failures are consequences of the first (on Dec 10 three "its check did not run" lines were taken for a cascade of the 005 failure and cost a second cycle); 3. consolidate all identified corrections into one commit wherever possible; 4. local preflight must cover the actual CI harness requirements (for member releases, `scripts/db/members-workflow-test.sh` rules such as one member check per released migration), not just the individual checks; 5. bounded execution times for every command and no unnecessary polling (rely on PR notifications) |
| Release practice (in effect now) | Delivery | Related changes in fewer PRs; documentation, evidence and release records bundled with the release they describe; parallel work sequenced so one merge does not restart several runs; no standalone PRs where a bundle fits |
| Verification limits of the other member workflows | Delivery, SP-PRODUCT-003 close (Dec 13, 2026) | The out-of-order release workflow (40 minutes) and the member access activation workflow (30 minutes) run the same end to end sequence that needed 90 minutes in `deploy-db-members-production` (PR #306; the sequence alone takes about 35 minutes). Raise them in the CI optimization PR above, or before either is next needed; limit only, no step or check removed |
