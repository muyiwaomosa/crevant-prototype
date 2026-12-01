# Delivery tracker

The one authoritative tracker. A deliverable is **done** only when the founder
has accepted it on staging.

Stages, in order: **Not started**, **In development**, **Built** (complete in a
pull request), **Tested** (local suites and CI green), **Merged** (on `main`;
merging approves its migration checksums under D7), **Deployed** (database on
staging and the `staging` app at that commit), **Accepted** (the founder used it
on staging and signed off).

**Final release readiness phase (from Nov 27):** what remains, with owner, dependency, effort and acceptance criteria, is in `docs/ACCEPTANCE-CHECKLIST.md` (the single actionable list). The MVP scope and the landing page are frozen; SP-BRAND-003 is accepted and closed (www.splitpost.ca serves `ac40597`).

Infrastructure (Nov 27): Vercel Pro; the staging app follows the `staging` branch, now at `00ee129` (every merged pull request through #133; #134 changed only the public landing page). Supabase: one Splitpost Production organization on Pro holds staging (`crevant-staging`, daily backups), member Production, the waitlist and the rehearsal project. Every migration through 20261219000000 is applied on staging (run 50, Nov 27). Founder acceptance is under way: initial feedback Nov 27 (UX-01 to UX-05 below).

Staging app: https://splitpost-app-git-staging-crevant.vercel.app (the `staging`
branch, fast-forwarded only to merged `main`). Founder actions and acceptance
steps: `docs/STAGING-ACCEPTANCE.md` (section 0 is the action guide).

## Two workstreams (from Nov 26)

**Workstream A: release readiness** (December 23 gates). Staging acceptance,
real-device video test (in progress, founder), the staging recovery exercise
(after the first daily backup), security and privacy validation, legal
readiness, Production batches PB-1 to PB-4. Rows below.

**Workstream B: product experience** (founder review, Nov 26;
`docs/design/SP-REFINE-001.md`, previews
https://claude.ai/artifact/LT9k8aSFrFMz6MxRqtsvQ9).

| Item | Stage | Evidence | Next |
|---|---|---|---|
| H1 Home: one feed, Clique row with the approved rings and counts, catch-up then earlier posts (approved decision) | **Merged** (PR #123) | Unit suite and the affected journeys pass | On staging |
| V1 Visual fidelity: logo header, immersive post cards, Home without the composer | **Built** (PR #128): Home without title or composer, immersive cards, display face for short posts | Unit tests; social, content, photo, video and creator journeys; screenshots | Post card overflow menu with P1; target December 10 |
| D1 Discover: search first, For you, People, Topics | **Built** (PR #128): one question, search, three ways in, one recommended person, a few posts; focused views with the face transition; Topics shows who and what | Unit tests; social and consumer journeys; screenshots | Staging review |
| P1 Profile: public profile versus Your insights; Reach, Connection, Earnings | **Built** (PR #128): public profile with counts, actions and the "···" menu; your profile with Edit profile, See as others do, Your insights card (three faces), posts, Settings | Unit tests; ten profile-related journeys; screenshots | Staging review |
| N1 Names: Reach, Connection, Earnings | **Merged** | Profile tabs renamed; data unchanged underneath | On staging |
| G1 Goals engine (versioned, founder-set values, no defaults) and G3 simulated locked earnings (locked, eligible, settled; consumer Option A) | **Built and tested**, behind the progression switch (off) | Migration 20261217000000: behaviour test 300 (7 checks), staging check 033, rollback (10 checks) in the rollback suite (125 pass), reconciliation invariant; full database suite passes | PR for review; founder D7 approval of the checksum at merge; then staging |
| G2 creator progress, G4 consumer (supporter) progress, G5 simplified My Split, Control Center goals panel | **Built and tested**, behind the same switch | 6 unit tests (switch off unchanged, unset goals, progress and next step, restriction, founder goals and settlement); browser journey `progression-journey` passes (WCAG 2.2 AA, 320 and 390 px, no CSP violations) and leaves the switch off; the consumer and founder journeys pass after it | Same PR as G1 |
| SP-PRG-001 Progression and Engagement Framework (approved Nov 26) | **Built and tested locally**, behind the switch (off) | `docs/SP-PRG-001.md`, alignment in `docs/SP-PRG-001-ALIGNMENT.md`. Migration 20261218000000: approved benchmarks recorded, metric definitions aligned (UTC weeks, eligible members, returning supporters, ledger-based engagement), review before release, targeted holds, compensating corrections, scorecard. Behaviour test 300 (8 blocks), staging checks 033 and 034, rollback suite 128 pass, 899 unit tests, journeys (rewards, progression, consumer, founder) pass | **Merged** (PR #127); **applied to staging** (run 49, checks 033 and 034 passed; progression switch off); Control Center forms in PR #128; decisions 1 to 3 approved (alignment, section 9) |
| Migration 20261219000000: pilot balance closure on deletion, SP-PRG-001 activation definitions, routine versus flagged review triage | **Built and tested locally** (checksum `7e24ff72...49520176`) | Behaviour test 310 (3 blocks), staging check 035, rollback suite 131 pass, 904 unit tests, journeys pass | **D7 approved Nov 27; merged** (PR #129, 12303fe); **applied to staging** (run 50, all staging checks passed including 035; 0 closures; progression switch off) |
| Post card Report menu | **Built**: Report moved into the post's "···" menu (other people's posts only) | Unit tests; moderation and photo journeys | With 20261219 PR |
| F1 Connection framework | **Approved in principle**; weighted Connection Score, leaderboards, rankings and advanced achievements **deferred** (founder, Nov 26) | SP-REFINE-002, sections 1 and 5 | After launch |
| F2 Locked creator earnings (simulated) | **Approved**: append-only states; Splitpost never absorbs a locked amount | SP-REFINE-002, section 3 | Built in G3; deletion, dormancy, disqualification and legal treatment stay open |
| F3 Consumer eligible points before qualification | **Option A approved** (include and lock) | SP-REFINE-002, section 4 | Built in G3 |
| F4 Interactive advertising | **Approved as a controlled experiment** in principle | SP-REFINE-002, section 6 | After launch unless the founder asks otherwise |
| UX-01 Account links out of the sidebar and phone header | **Built** (approved Nov 27): account settings under Profile, Settings; Feedback and the pilot line kept | Unit tests; journeys | PR with SP-UX-002 |
| UX-02 Video readiness | **Confirmed gated**; founder running the device tests | Staging check 029 | Founder |
| UX-03 Recognition, goal progress, milestones, next actions | **Built** (approved direction): recognition only for server-recorded contributions; rings, bars, one action per goal; a met goal acknowledged once | Unit tests; progression, social journeys | PR with SP-UX-002; founder visual review |
| UX-04 My Split: My Split, My Goals, My Activity | **Built** (approved direction): split first with the official symbol, creator and supporter, unlocked and locked, simulated; plain-language terms behind "What do these mean?"; empty states | Unit tests; progression, rewards, consumer journeys | Same |
| SP-UX-002 Value-first welcome and tailored first steps | **Merged and on staging** (PR #130, `6023da7`): five faces before setup (Skip, Back, Continue, Get started; swipe, keys, reduced motion), again from Profile; first steps tailored by the goal answer and interests | Unit tests; social journey walks all five faces with an accessibility check; `docs/design/ux-refine/SP-UX-002.md` and `sp-ux-002-*.png` | Founder final review, then merge |
| SP-UX-003 Guided experience and progression remediation (approved Nov 28) | **Built** (front end only, no migration): unified My Split, one Your Insights page, Discover compact tabs and rows, Home Getting started guide with both journeys, Help & getting started, optional app tour, wording corrections | Unit suite; affected browser journeys updated; `docs/design/ux-refine/SP-UX-003.md` | PR, staging acceptance of affected items only |
| Intermittent ad view unit test | **Resolved**: a finished ad observer could start a view timer; it can no longer (regression test fails without the fix) | 12 repeated runs pass | Merged with the package |
| SP-BRAND-002 Landing page (creators and supporters) | **Published and complete** (PRs #130 and #131; www.splitpost.ca serves `6023da7`), frozen until market feedback: eight-section story with the exact copy, real app screens in HOW, every photo verified and licensed; 213 public-site browser checks pass | `docs/design/brand/SP-BRAND-002.md`; decisions 1 to 7 implemented and approved Nov 27 ("future" approved; unverifiable photos and the sample avatar replaced with verified Unsplash photos) | Founder publication approval, then merge with SP-UX-002 (publishes the public site). After publication: messaging and design frozen until meaningful feedback from prospective members |
| SP-BRAND-003 Landing refinement: logo-split hero, curated demo screenshots, HOW problem statements | **Accepted and closed** Nov 27 (PR #134, `ac40597`, live) | All CI green including the production-address launch check; founder visual approval | Landing page frozen again |
| L1 Landing page visual assets | **Superseded** by SP-BRAND-003 (real app screens from a curated demo community) | | None |
| SP-BRAND-004 (Nov 28, follows SP-BRAND-003): Section 2 locked wording, hero illustration, value-flow illustration, BR-003 to BR-005 layout, BR-006 safeguards | **Built** on `claude/sp-brand-website-refine` (draft PR #145), synced with main | Public-site unit and browser checks; previews; `docs/design/brand/SP-BRAND-004.md` (with the financial sources) | Founder visual approval; counsel view on the sourced "billions" sentence; founder copy for BR-003 to BR-005 |
| UX-004-01 (SP-UX-004) and the final website brief (Nov 29): website messaging and design | **Merged** in PR #162 (Nov 29, `085bab3`); release preparation (founder sign-off, retirements, previews moved to `claude/website-design-records`, waitlist readiness, claims register) on `claude/website-release-prep`; recovers PR #152 (marked merged, files never reached main) | Every approved line of the final brief implemented verbatim (traceability matrix), unified WHO, A BETTER FUTURE, three use cases with licensed photos, HOW with The problem / How Splitpost helps and new app screens from a sample-data harness, One account. One journey., the pilot invitation, /join and both confirmation states; public-site unit and browser checks pass; previews on `claude/website-design-records` | Founder visual acceptance and release authorization; counsel review of L1 to L8; verification email sending configured before the form is switched on; remaining decisions in `docs/design/website/DECISIONS.md` |

**Impact on December 23:** H1, V1, D1 and P1 are about 7 working days of UI
work with no database change. The lean progression plan (G1, G2, G3, G5) is
about 10 more, behind a switch, merged by December 12 if approved by
December 1; together they are tight, so the UI refinements should be limited
to the previews confirmed first (SP-REFINE-002, section 2).

## Deliverables

| Deliverable | Stage | Evidence | Next step |
|---|---|---|---|
| IP-1 Foundation (registration, auth, invitation links, launch gate) | Deployed (database) | PR #106; applied Nov 25 | Staging steps A to D, then acceptance |
| IP-2 Relationships and Home | Deployed (database) | PR #107; applied Nov 25 | Acceptance |
| IP-4a Content, IP-4b Discovery and sharing | Deployed (database) | PR #108; applied Nov 25 | Acceptance |
| IP-4c Fair rotation, search measurement, public previews | Deployed (database) | PR #109; applied Nov 25 20:34 | Acceptance after steps A to D |
| IP-6 Contributions and rewards (simulated) | Deployed (database) | PR #110; applied Nov 25 20:34 | Acceptance |
| IP-3 Governance and its refinements | Deployed (database) | PRs #110, #111; applied Nov 25 20:34 | Acceptance |
| IP-7 Advertising, image and video creatives, frequency caps | Deployed (database) | PRs #111, #112; applied Nov 25 20:34 | Acceptance |
| IP-8 Intelligence (creator faces, My Split story, advertiser report, Control Center, North Star) | Deployed (database) | PR #112; applied Nov 25 20:34 | Acceptance |
| IP-9a Unified account and progressive onboarding: optional goal question with no public label, inviter shown with Follow or Not now, My Split education, creator setup (3 posting topics, first post, invitation link), creator suggestions for members who post or chose topics | Deployed (database) | PR #113; applied Nov 25 21:46 | Acceptance after steps A to D |
| IP-9a Control Center registration and invitation tools (pause, limits, creator-attributed links, list, revoke) | Deployed (database) | PR #113; applied Nov 25 21:46 | Acceptance after steps A to D |
| IP-9a Advertising requests from the member's own account, routed to managed onboarding; the advertiser's own aggregate report | Deployed (database) | PR #113; applied Nov 25 21:46 | Acceptance after steps A to D |
| IP-9b Landing page: signature line, Find your path (creators, members, advertisers; one destination), one disclosure band, Join the Waitlist or Join Splitpost wording switch, `/tour` retired | Merged | PR #113 | Deployed with the staging app; copy needs founder review |
| IP-10a Privacy requests (copy, correction, deletion) and audited account deletion keeping the anonymous ledger | Deployed (database) | PR #113; applied Nov 25 21:46 | Acceptance after steps A to D |
| IP-10a Operational switches (ads, sharing, video posts; registration, rewards and photos shown together) | Deployed (database) | PR #113; applied Nov 25 21:46 | Acceptance after steps A to D |
| IP-5 Video posts (everything except activation), with separate upload and playback controls and an emergency stop | Deployed (database) | PR #114; applied Nov 26 00:47 (run 45710436593) | A5 (110 MB limit), A7 (device test), then acceptance |
| Four stakeholder journeys end to end (creator, consumer, advertiser, founder) | Merged | PR #114; 19 journeys pass in CI | Hands-on acceptance on staging |
| Release hardening, part 1: security and authorization review and its fixes (migration 20261214000000) | Deployed (database) | PR #114; applied Nov 26 00:47 | Acceptance |
| Founder decisions of Nov 25: own-audience referrals recognized (20 points, 5 a day, configurable pilot parameters pending economic validation; recognition, never redeemable), moderator discipline escalated to the founder, Money & Business advertising policy | Deployed | PR #115, Nov 26 01:28 (9270ea5); applied to staging Nov 26 03:15 (run 45736045685, all checks passed) | Acceptance |
| Ad placement regression test: feed and post serves of one campaign, attributed by placement, valid counts, report split, nothing served while off (permanent regression suite, accepted by the founder Nov 26) | Merged | PR #115; test 280 runs in every Database CI job; the founder journey sees the Home feed ad on purpose, with exact counts | Done |
| Defects found in testing: a like tapped before a post card finished mounting was undone on screen; a second tap during "Skip the rest" could skip a setup step | Merged | PR #115; each with a unit test that fails without the fix | Acceptance |
| Release hardening, part 2: first-load speed on emulated phones (sign-in 2.7 to 2.1 s on Slow 4G), database timings at 30 times pilot size, backup and restore drill in every CI run, financial and advertising reconciliation (12 checks), recovery procedure, recovery screen instead of blank pages, page titles and focus after navigation, ad views counted only in a visible tab | Merged | PR #116, Nov 26 (9908901); accepted by the founder; recovery objectives approved (RPO 24 h, RTO 4 h) | Staging app at 9908901; real-device check and acceptance (staging guide, Journey 9) |
| Pilot media disclosure: "Keep your original" in the composer when a photo or video is attached; privacy notice draft line | Tested | PR #117; unit tests; photo, creator and video journeys | Merge, then acceptance (row 64) |
| Recovery after a restore: deleted accounts and posts stay deleted (deletion register, migration 20261216000000; D7 approved Nov 26, conditional) | **Merged** (PR #120, 74d41d7; migration applied to staging by run 45861107192) | Register written in the same transaction as each deletion; reported to the Edge Function log at once after each deletion (`/deletions`) and retried by the 15-minute drain; a row unlogged after 30 minutes fails the reconciliation. Recovery: export the live register before restoring (complete), else the log; restrict again after the restore; reconciliation is idempotent; reopening rules fail safe; residual risk documented by path (`docs/RECOVERY.md`). Recovery exercise passes locally and in CI | post-media v3 deployed and verified on staging (Nov 26). **Immediate reporting confirmed on staging:** the latest deletion reached the function log in 1 second (run 45878052395); the scheduled drain runs every 15 minutes. **Completeness** is now checked as well: staging check 032 fails on any post or comment deletion without a register row, any founder account deletion without its own register row (matched one by one), or any row not logged. Its first staging result comes with step 3 of the recovery exercise; not accepted until then. Then the exercise on staging after the transfer (action 7). Not complete until then. Incomplete evidence keeps a restored app restricted until resolved |
| Video journey failed once in CI (PR #120): no video post found right after posting | Fixed (test synchronization) | Cause shown: the wait for the post text also matched the composer, because React keeps a controlled textarea's text in sync with what is typed, so the database was read before the post was saved. The video and photo journeys now wait for the rendered post card. Not an app defect | Both journeys pass locally; CI on the next push |
| Intermittent failure of the ad view unit test | **Resolved Nov 27** (see the UX rows above) | Root cause found and fixed | None |
| Supabase consolidation: staging into the Pro organization (daily backups, 7-day logs, 110 MB upload limit) | **Done** (founder, Nov 26) | Same project and reference after the transfer; Edge Functions verified again: post-media 454 checks (run 45878056710), avatar 225 checks (run 45878061367), 0 failures, same builds; staging checks run 45878052395 all passed after the transfer (database connectivity with full TLS verification, every security and separation check, 36 migrations matching, scheduled cleanup at 18:45). Global upload limit set to 110 MB (founder). Cost about $55 a month until the rehearsal project is retired, then about $45; no new subscription | Founder: action 7 (confirm the first daily backup). The rehearsal project stays until the recovery exercise has passed on staging, its dependencies are ruled out, and the founder explicitly approves deleting it |
| "See Splitpost" screenshots on the landing page | Not started | Needs the Dec 7 build | Take from staging after acceptance starts |

| Production batch | Planned | Status |
|---|---|---|
| PB-1 Operations (SMTP, drain key, health checks, ledger) | Nov 28 | Prepared, awaiting founder approval (`docs/STAGING-ACCEPTANCE.md`, section 4) |
| PB-2 Migrations and functions | Dec 16 | Not started |
| PB-3 Release candidate fixes | Dec 20 | Not started |
| PB-4 Open external access | Dec 23 | Not started; needs separate authorization |
| Before wider commercial launch | Before PB-4 or any cohort beyond the controlled pilot | **Required:** a media backup and recovery approach for photos and videos (accepted as absent for the controlled pilot only, Nov 26); revisit point-in-time recovery |

## Acceptance findings

Stages here: **Local** (local tests), **CI** (all six checks), **Staging**
(deployed and checked by Claude), **Founder** (accepted by the founder on
staging).

| Finding | Local | CI | Staging | Founder | Status |
|---|---|---|---|---|---|
| BUG-001 photo post, BUG-002 profile picture upload, BUG-003 existing feed photo: "We couldn't reach Splitpost" while text worked (Nov 26) | Media journeys pass | Pass | Functions deployed and answering | **Accepted** Nov 26 on the canonical staging URL: photo post, photo with caption and topic, photo after refreshing, profile picture upload and after refreshing, photo post deletion | **Resolved** in the tested staging environment. Likely cause, not conclusively verified: the app was opened on an address the media functions don't accept |
| A media service failure was shown as "check your connection" | Fixed (code MEDIA-UNREACHABLE; console names the function and page address) | Pass | Deployed (PR #118, 40a055b) | Not exercised (no failure since) | Done |
| Text post, text post with a topic, sign-in | Pass | Pass | Deployed | **Accepted** Nov 26 | Done |
| Video readiness | Video journey passes | Pass | Bucket private, 110 MB, MP4 and JPEG; device-test page `/app/video-test` for the founder and testers only; video posts off and refused until both phone results and the cap are recorded; playback on. Staging post-media runs 74d41d7 (v3, deployed by the founder and verified Nov 26, run 45862869246: 454 checks). Staging moved to Pro and the global upload limit is 110 MB (Nov 26): **ready for the real-device test** | Founder: action 5 (device test, in progress), then 6 (switch on, staging only). Video storage cap of 50 GB approved for the pilot (Nov 26), with storage and bandwidth monitored in Control Center. **Not accepted** until both phone results are recorded as passed |

## Critical path to December 23 (updated Dec 1, SP-UX-001 revision 4)

External onboarding (PB-4) stays at **December 23**, subject to every gate
below. This section supersedes the Nov 26 path that follows it.

**Dec 1 changes.** The founder granted **visual acceptance of Cobalt
Signature** (functional acceptance pending, Dec 17 to 19) and asked for an
experience refinement, assessed in `docs/SP-UX-001.md` section 10 (UX-19 to
UX-29). Phase 1 adds packages to the baseline and **a second baseline
migration**, `20261231500000_ux_refinement.sql` (M2: covers, Boost your score
read model, insights additions, repost resurfacing once, tour progress;
proposed, not yet written).

| Package | Contents | Register | Target |
|---|---|---|---|
| L | Swipe-down bottom sheets | UX-27 | Dec 3 |
| H | Header Insights and Settings icons; Insights and My Split without duplicates | UX-20 | Dec 4 |
| M2 | Migration `20261231500000`: built and tested | UX-19, 21, 22, 24, 25 | **Built Dec 1** (branch `claude/sp-ux-001-r2-db`, not applied; release steps in SP-UX-001 10.7); **staging Dec 11; member Production Dec 16 (founder gate)** |
| I | Engagement order, Repost separate from Share, the eye, Post Insights (Overview, Audience, Attention) | UX-23, 24, 25 | Dec 11 |
| J | Boost your score; My Split simplification | UX-22, 28 | Dec 12 |
| N | Custom covers (frontend); avatar and post-media Edge Function updates | UX-19 | Dec 12; functions on staging Dec 11, on Production Dec 16 **before** M2 |
| K | Interactive tour (sandboxed demo actions) | UX-21 | Dec 15 |
| Q | Copy register applied (`docs/sp-ux-001/copy-register.md`) | UX-29 | Dec 16 |
| G | Final states, desktop and accessibility pass, now including H to N | UX-15 | Dec 16 |
| S | Integrated staging acceptance; fixes Dec 21 | All | **Dec 17 to 19** |
| P | Production frontend release (integration branch to main) | All | **Dec 22**, needs M and M2 on member Production |
| PB-4 | Pilot | — | **Dec 23** |

**M2 Production apply gate.** Member Production apply on Dec 16, after a
backup and after M (Dec 10), using the existing workflow: plan shows exactly
`20261231500000` pending with the five held migrations still held; the
post-media and avatar function updates are deployed first; the member checks
include the new `052_ux_refinement.sql`. The release on Dec 22 needs M2
recorded on Production.

**Production release prepared (Dec 1): founder and test accounts only.**
`docs/SP-UX-001-PRODUCTION-RELEASE.md` has three gates:
1. Read-only state query, backup, and `check` and `plan` runs.
2. post-media and avatar from `d15e148`, then M and M2 applied.
3. r2 merged to `main`, then the smoke test.

What the evidence shows:
* Member Production has every migration through 20261231300000 (run
  46327825527).
* Pending: exactly 20261231400000 and 20261231500000.
* Functions: post-media v3 (`1fa2e7a`) and avatar v1 (`d278415`).
* app.splitpost.ca serves `d15e148`.

View counts on other members' posts have no switch. They stay inert while at
most 5 accounts can exist; the query checks this. A server-side
`post_viewer_counts` switch (a small migration) or notice v1.1 is needed
before registration is raised. Covers stay off. Nothing has been run yet.

**Threats to the dates (flagged):**
1. **Interactive tour (K)** is L effort, touches every screen and depends on
   H, I and J. If it isn't Tested by Dec 15, the existing inline tour ships on
   Dec 22 and the interactive tour moves to January.
2. **A third migration gate** (M2: staging Dec 11, Production Dec 16) in the
   same weeks as M (Dec 8 and 10), M1, PB-1 and M8. A slip of M2 past Dec 18
   removes I, J, N and K's server parts from the Dec 22 release (they fall
   back to existing reads), and a slip past Dec 21 moves the release.
3. **Covers** need two Edge Function deploys per environment (founder steps)
   and a privacy notice line before the switch is on in Production
   (decision F2). Without the notice by Dec 19, covers ship switched off.
4. **Compressed final pass:** G and the copy register (Q) both land on Dec 16,
   with frontend packages B to F still in flight; there's no contingency day
   left before acceptance.
5. Phase 2 (attention instrumentation, total views, viewing time) and Phase 3
   (viewer identities) are **not** in the Dec 23 scope and need a privacy
   notice version (Phase 2) or privacy review and founder approval (Phase 3).

**Product.**
* SP-GAM-003, the Connection Economy: steps 1 to 8 are done. Steps 9 to 12
  are with the founder (progress record in `docs/SP-GAM-003-RELEASE.md`
  section 9). Target Dec 1. Its end-to-end Connection Points check is the
  **economic validation** gate.
* SP-UX-001 baseline (`docs/SP-UX-001.md` section 7):
  * work packages A to G, Dec 1 to 16;
  * each one deployed to the staging app for progressive founder
    acceptance as it lands;
  * integrated acceptance and regression Dec 17 to 19;
  * fixes Dec 21;
  * Production release Dec 22.

**Production batches**, kept with their own approvals:
* **PB-1** operations: SMTP, drain key, health checks, ledger. Founder
  approval is outstanding. It must land before Dec 22, because the release
  depends on working email.
* **PB-2** migrations and functions: the SP-UX-001 baseline migration
  `20261231400000`. Staging apply Dec 8, member Production Dec 10 (moved
  forward from Dec 16). Then **`20261231500000`** (M2, revision 4): staging
  Dec 11, member Production Dec 16, with the post-media and avatar function
  updates deployed before it in each environment.
* **PB-3** release candidate fixes, Dec 21 to 22.
* **PB-4** open external access, Dec 23. Separate authorization.

**Readiness gates that must all be green before PB-4**

| Gate | Item | Owner | Status | Due |
|---|---|---|---|---|
| Legal | M1: founder approval of the interim policies, with the FOUNDER TO CONFIRM fields and residual risks recorded in `docs/LEGAL-GOVERNANCE.md` §7 | Founder | Open | Dec 12 |
| Legal | Rewards Rules 1.1 published and required, with member re-acceptance | Founder, engineering | **Done** (Nov 29 to 30) | — |
| Legal | Privacy notice: no change needed for the baseline as first planned. **Revision 4 (decision F2):** custom covers, the Reposts tab visible to others and view counts on other members' posts each need a notice line. Either a v1.1 approved with M1 by Dec 12 (recommended), or the January bundle with Rules 1.2 (D11), with covers switched off on Production, the tab own-only and the eye creator-only until then. Attention data (Phase 2) needs its own notice version in January | Founder, engineering | Open (F2) | Dec 12 or Jan |
| Operational | PB-1 operations; the Auth email templates (confirm signup and reset password); the backup confirmation at activation (M10) | Founder | PB-1 open; templates open | Dec 12 |
| Operational | Video: device test and switch (photos and text can open first if video slips) | Founder | In progress | Dec 16 |
| Operational | Staging recovery exercise; the member photo and video backup is accepted as absent for the controlled pilot | Founder authorizes | Open | Dec 16 |
| Security | Release-hardening suite, axe on every changed screen, and the SP-UX-001 migration's security checks (all new functions definer-only, never anon) | Engineering | Ongoing per package | Dec 19 |
| Governance | M4: the founder's written authorization row in `docs/MEMBER-PRODUCTION.md`; the release record in `docs/LEGAL-GOVERNANCE.md` | Founder, engineering | Open | Dec 22 |
| Stakeholder acquisition | M8: name the first cohort (up to 25) and approve the invitation text; single-use links | Founder | Open | Dec 19 |
| Economic validation | The SP-GAM-003 end-to-end Connection Points check, and the first settlement dry run on staging | Founder, engineering | Open | Dec 5 |
| Investor intelligence | The founder North Star and intelligence overview, with early-access cohorts identifiable (M9, done). The SP-UX-001 creator insights add the creator view. Confirm the overview reads correctly with real early-access activity | Engineering, founder review | Partly done | Dec 19 |
| Acceptance | Integrated end-to-end and regression testing on staging | Founder | Planned | Dec 17 to 19 |

**Schedule risks:**
1. The migration gates (M: Dec 8 and Dec 10; M2: Dec 11 and Dec 16). A slip
   of more than two days in M moves acceptance; for M2, see the threats in
   the Dec 1 changes above.
2. The founder-owned legal and operational items: M1, PB-1 and M8 all fall
   in the same weeks as progressive acceptance.
3. Video, which can follow without blocking PB-4.

## Critical path to December 23 (superseded, Nov 26)

1. **Working staging:** done (founder signed in, media accepted Nov 26).
2. **PR #120** (deletion register) merged and applied to staging (Claude),
   then **one post-media deployment** (founder, action 1): video and deletion
   reporting together.
3. **Staging transfer to Pro**: done Nov 26 (founder), with the 110 MB limit. It was a dependency:
   the 110 MB upload limit (action 4), and so the video device test, cannot
   be set on Free. It also brings the daily backups the staging recovery
   exercise needs.
4. **Video device test** (founder, half a day; action 5), then video on
   staging (action 6).
5. **Remaining acceptance** (founder, action 10), fixes, then PB-2 to PB-4
   with their own approvals.

**Assessment:** December 23 remains achievable if the transfer happens by
December 3 and the device test by December 10. The transfer is now the main
schedule risk for video, because it gates the upload limit. If video slips,
the pilot can open with photos and text first and video on staging later,
which needs no change to the code.

## Genuinely outstanding against the approved MVP scope (Nov 27)

Everything else in the approved scope is built, merged and on staging. What
remains, by kind:

**Remaining development:** none. The intermittent ad view test is resolved.

**Experience refinements:** UX-01, UX-03, UX-04 and SP-UX-002 are merged
(PR #130) and on staging at `6023da7` (Nov 27). SP-BRAND-002 is published
and complete; its messaging and design are frozen until meaningful market
feedback.

**Acceptance testing** (founder, on staging): the full member journey
(`docs/FOUNDER-TESTING-GUIDE.md`) with progression on, and the real-device
speed check. The consolidated list of what needs the founder and what Claude
completes is `docs/ACCEPTANCE-CHECKLIST.md`.

**Operational readiness:** the video device test, then video on staging
(founder); the staging recovery exercise (needs the founder's written
authorization for the in-place restore); PB-1 member Production operations
(SMTP, drain key, health checks; awaiting approval); "See Splitpost"
screenshots for the landing page from staging.

**Legal dependencies:** the Rewards Rules review (before allocation
percentages are shown to members), the pilot privacy notice and policies in
`docs/policies/` (before external invitations), the regulated financial
products review (deferred).

**Production release activities:** PB-2 migrations and functions (Dec 16),
PB-3 release candidate fixes (Dec 20), PB-4 external access (Dec 23), each
with its own authorization, and the cohort plan (N10). Production activation,
external pilot access and real financial transactions remain unauthorized
until then.

No new functionality is planned beyond these.
